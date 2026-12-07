import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { Appointment } from "../src/types/clinic.ts";

export const CLINIC_TIME_SLOTS = [
  "9:00 AM",
  "10:00 AM",
  "11:30 AM",
  "1:00 PM",
  "2:00 PM",
  "3:30 PM",
  "4:30 PM",
] as const;

const DATA_DIR = path.resolve(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "appointments.json");

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTomorrowDateString(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const day = String(tomorrow.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function normalizeDate(rawDate?: string): string {
  if (!rawDate || typeof rawDate !== "string") {
    return getTodayDateString();
  }
  const trimmed = rawDate.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "today") {
    return getTodayDateString();
  }
  if (lower === "tomorrow") {
    return getTomorrowDateString();
  }

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // Try parsing natural date strings like "December 7, 2026" or "12/07/2026"
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const day = String(parsed.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  return trimmed;
}

export function normalizeTimeSlot(rawSlot?: string): string | null {
  if (!rawSlot || typeof rawSlot !== "string") {
    return null;
  }
  const cleaned = rawSlot
    .trim()
    .toUpperCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");

  // Direct / zero-padded match against canonical slots
  for (const slot of CLINIC_TIME_SLOTS) {
    const zeroPadded = slot.replace(/^(\d):/, "0$1:");
    const noSpace = slot.replace(/\s+/g, "");
    const zeroNoSpace = zeroPadded.replace(/\s+/g, "");
    if (
      cleaned === slot ||
      cleaned === zeroPadded ||
      cleaned.replace(/\s+/g, "") === noSpace ||
      cleaned.replace(/\s+/g, "") === zeroNoSpace
    ) {
      return slot;
    }
  }

  // Handle hour-only or 24-hour formats like "2 PM", "14:00", "16:30", "10"
  const match24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    let hour = Number(match24[1]);
    const min = match24[2];
    const period = hour >= 12 ? "PM" : "AM";
    if (hour > 12) hour -= 12;
    if (hour === 0) hour = 12;
    const candidate = `${hour}:${min} ${period}`;
    const found = CLINIC_TIME_SLOTS.find((s) => s === candidate);
    if (found) return found;
  }

  const matchHourPeriod = cleaned.match(/^(\d{1,2})\s*(AM|PM)$/);
  if (matchHourPeriod) {
    const candidate = `${Number(matchHourPeriod[1])}:00 ${matchHourPeriod[2]}`;
    const found = CLINIC_TIME_SLOTS.find((s) => s === candidate);
    if (found) return found;
  }

  return null;
}

function createSampleAppointments(): Appointment[] {
  const today = getTodayDateString();
  const nowIso = new Date().toISOString();
  return [
    {
      id: "apt-demo-1",
      confirmationId: "CGC-4821",
      patientName: "Aarav Sharma",
      date: today,
      timeSlot: "9:00 AM",
      reason: "Routine Dental Cleaning & Exam",
      status: "Confirmed",
      createdAt: nowIso,
    },
    {
      id: "apt-demo-2",
      confirmationId: "CGC-7194",
      patientName: "Priya Verma",
      date: today,
      timeSlot: "1:00 PM",
      reason: "Porcelain Crown Consultation",
      status: "Confirmed",
      createdAt: nowIso,
    },
  ];
}

class AppointmentStore {
  private appointments: Appointment[] = [];

  constructor() {
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.appointments = parsed;
          return;
        }
      }
    } catch {
      // Fallback to fresh demo data if file cannot be read
    }
    this.appointments = createSampleAppointments();
    this.persist();
  }

  private persist(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(this.appointments, null, 2), "utf8");
    } catch {
      // In-memory state continues to work even if disk write fails
    }
  }

  public getAll(): Appointment[] {
    return [...this.appointments].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      const idxA = CLINIC_TIME_SLOTS.indexOf(a.timeSlot as (typeof CLINIC_TIME_SLOTS)[number]);
      const idxB = CLINIC_TIME_SLOTS.indexOf(b.timeSlot as (typeof CLINIC_TIME_SLOTS)[number]);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      return a.timeSlot.localeCompare(b.timeSlot);
    });
  }

  public resetDemoData(): Appointment[] {
    this.appointments = createSampleAppointments();
    this.persist();
    return this.getAll();
  }

  public checkAvailability(rawDate: string): {
    date: string;
    availableSlots: string[];
    bookedSlots: string[];
    clinicHours: string;
  } {
    const date = normalizeDate(rawDate);
    const bookedSlots = this.appointments
      .filter((apt) => apt.date === date && apt.status !== "Cancelled")
      .map((apt) => apt.timeSlot);

    const availableSlots = CLINIC_TIME_SLOTS.filter(
      (slot) => !bookedSlots.includes(slot)
    );

    return {
      date,
      availableSlots,
      bookedSlots,
      clinicHours: "9:00 AM - 5:00 PM",
    };
  }

  public bookAppointment(params: {
    patientName: string;
    date: string;
    timeSlot: string;
    reason: string;
  }):
    | {
        success: true;
        confirmationId: string;
        appointment: Appointment;
        message: string;
      }
    | {
        success: false;
        error: string;
        availableSlots: string[];
      } {
    const patientName = (params.patientName || "").trim();
    const reason = (params.reason || "").trim() || "General Consultation";
    const date = normalizeDate(params.date);
    const normalizedSlot = normalizeTimeSlot(params.timeSlot);

    if (!patientName) {
      return {
        success: false,
        error: "Patient name is required to book an appointment.",
        availableSlots: this.checkAvailability(date).availableSlots,
      };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return {
        success: false,
        error: `Could not understand the date "${params.date}". Please provide a valid calendar date.`,
        availableSlots: [],
      };
    }

    const availability = this.checkAvailability(date);

    if (!normalizedSlot) {
      return {
        success: false,
        error: `"${params.timeSlot}" is not a standard clinic appointment slot. Please choose from the available slots.`,
        availableSlots: availability.availableSlots,
      };
    }

    if (!availability.availableSlots.includes(normalizedSlot)) {
      return {
        success: false,
        error: `The ${normalizedSlot} slot on ${date} is already booked.`,
        availableSlots: availability.availableSlots,
      };
    }

    const confirmationId = `CGC-${crypto.randomInt(1000, 9999)}`;
    const newAppointment: Appointment = {
      id: `apt-${crypto.randomUUID().slice(0, 8)}`,
      confirmationId,
      patientName,
      date,
      timeSlot: normalizedSlot,
      reason,
      status: "Confirmed",
      createdAt: new Date().toISOString(),
    };

    this.appointments.push(newAppointment);
    this.persist();

    return {
      success: true,
      confirmationId,
      appointment: newAppointment,
      message: `Appointment confirmed for ${patientName} on ${date} at ${normalizedSlot} (${reason}). Confirmation ID: ${confirmationId}.`,
    };
  }

  public cancelAppointment(params: {
    patientName: string;
    date: string;
  }):
    | {
        success: true;
        cancelledAppointment: Appointment;
        freedSlot: string;
        message: string;
      }
    | {
        success: false;
        error: string;
      } {
    const patientQuery = (params.patientName || "").trim().toLowerCase();
    const date = normalizeDate(params.date);

    if (!patientQuery) {
      return {
        success: false,
        error: "Please provide the patient's name to locate and cancel their appointment.",
      };
    }

    // Prefer exact match on patient name + date, fallback to substring match on patient name + date
    const isActiveStatus = (s: Appointment["status"]) =>
      s === "Confirmed" || s === "Rescheduled";

    let match = this.appointments.find(
      (apt) =>
        isActiveStatus(apt.status) &&
        apt.date === date &&
        apt.patientName.toLowerCase() === patientQuery
    );

    if (!match) {
      match = this.appointments.find(
        (apt) =>
          isActiveStatus(apt.status) &&
          apt.date === date &&
          (apt.patientName.toLowerCase().includes(patientQuery) ||
            patientQuery.includes(apt.patientName.toLowerCase()))
      );
    }

    if (!match) {
      return {
        success: false,
        error: `No active appointment was found for "${params.patientName}" on ${date}.`,
      };
    }

    match.status = "Cancelled";
    this.persist();

    return {
      success: true,
      cancelledAppointment: { ...match },
      freedSlot: match.timeSlot,
      message: `Cancelled ${match.patientName}'s ${match.timeSlot} appointment on ${match.date}. The ${match.timeSlot} slot is now open.`,
    };
  }

  public updateAppointmentStatus(
    id: string,
    status: "Completed" | "Cancelled"
  ):
    | { success: true; appointment: Appointment }
    | { success: false; error: string; code?: "NOT_FOUND" | "LOCKED" } {
    const match = this.appointments.find((apt) => apt.id === id);
    if (!match) {
      return { success: false, error: "Appointment not found.", code: "NOT_FOUND" };
    }
    if (match.status !== "Confirmed") {
      return {
        success: false,
        code: "LOCKED",
        error: `This appointment is already ${match.status.toLowerCase()} and cannot be changed.`,
      };
    }
    match.status = status;
    this.persist();
    return { success: true, appointment: { ...match } };
  }

  public rescheduleAppointment(
    id: string,
    rawDate: string,
    rawTimeSlot: string
  ):
    | { success: true; appointment: Appointment }
    | { success: false; error: string; availableSlots?: string[] } {
    const match = this.appointments.find((apt) => apt.id === id);
    if (!match) {
      return { success: false, error: "Appointment not found." };
    }
    if (match.status !== "Confirmed") {
      return {
        success: false,
        error: `This appointment is already ${match.status.toLowerCase()} and cannot be rescheduled.`,
      };
    }

    const date = normalizeDate(rawDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return {
        success: false,
        error: "Please provide a valid date in YYYY-MM-DD format.",
      };
    }

    const normalizedSlot = normalizeTimeSlot(rawTimeSlot);
    if (!normalizedSlot) {
      return {
        success: false,
        error: `"${rawTimeSlot}" is not a valid clinic time slot.`,
        availableSlots: this.checkAvailability(date).availableSlots,
      };
    }

    const conflict = this.appointments.find(
      (apt) =>
        apt.id !== id &&
        apt.date === date &&
        apt.timeSlot === normalizedSlot &&
        apt.status !== "Cancelled"
    );

    if (conflict) {
      return {
        success: false,
        error: `The ${normalizedSlot} slot on ${date} is already booked by ${conflict.patientName}.`,
        availableSlots: this.checkAvailability(date).availableSlots,
      };
    }

    match.date = date;
    match.timeSlot = normalizedSlot;
    match.status = "Rescheduled";
    this.persist();

    return { success: true, appointment: { ...match } };
  }
}

export const appointmentStore = new AppointmentStore();
