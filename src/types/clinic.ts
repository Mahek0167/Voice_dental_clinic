export type AppointmentStatus =
  | "Confirmed"
  | "Completed"
  | "Rescheduled"
  | "Cancelled";

export type DashboardTab = "voice" | "schedule" | "overview";

export interface Appointment {
  id: string;
  confirmationId: string;
  patientName: string;
  date: string; // YYYY-MM-DD
  timeSlot: string;
  reason: string;
  status: AppointmentStatus;
  createdAt: string;
}

export type ToolName =
  | "check_availability"
  | "book_appointment"
  | "cancel_appointment";

export type VoiceCallStatus =
  | "ready"
  | "connecting"
  | "listening"
  | "ai_speaking"
  | "executing_tool"
  | "disconnected"
  | "mic_blocked"
  | "error";

export interface TranscriptEntry {
  id: string;
  role: "user" | "assistant" | "tool";
  text: string;
  timestamp: string;
  toolName?: ToolName;
  toolArgs?: Record<string, unknown>;
  toolStatus?: "running" | "success" | "failed";
  toolSummary?: string;
}
