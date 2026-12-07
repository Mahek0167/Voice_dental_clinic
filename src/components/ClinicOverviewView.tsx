import { useMemo } from "react";
import {
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  Phone,
} from "lucide-react";
import type { Appointment } from "../types/clinic";

interface ClinicOverviewViewProps {
  appointments: Appointment[];
  today: string;
  slots: string[];
  onNavigateToVoice: () => void;
  onNavigateToSchedule: () => void;
}

export function ClinicOverviewView({
  appointments,
  today,
  slots,
  onNavigateToVoice,
  onNavigateToSchedule,
}: ClinicOverviewViewProps) {
  const metrics = useMemo(() => {
    let scheduled = 0;
    let completed = 0;
    let rescheduled = 0;
    let cancelled = 0;
    const occupiedToday = new Set<string>();

    for (const apt of appointments) {
      if (apt.status === "Confirmed" || apt.status === "Rescheduled") {
        scheduled++;
      }
      if (apt.status === "Completed") completed++;
      if (apt.status === "Rescheduled") rescheduled++;
      if (apt.status === "Cancelled") cancelled++;

      if (apt.date === today && apt.status !== "Cancelled") {
        occupiedToday.add(apt.timeSlot);
      }
    }

    const availableToday = Math.max(0, slots.length - occupiedToday.size);

    return {
      scheduled,
      availableToday,
      completed,
      rescheduled,
      cancelled,
      rescheduledOrCancelled: rescheduled + cancelled,
    };
  }, [appointments, today, slots]);

  const dailyBreakdown = useMemo(() => {
    return slots.map((slot) => {
      const booking = appointments.find(
        (apt) =>
          apt.date === today &&
          apt.timeSlot === slot &&
          apt.status !== "Cancelled"
      );
      return { slot, booking };
    });
  }, [appointments, today, slots]);

  return (
    <div className="space-y-6">
      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Total Scheduled Appointments
            </span>
            <CalendarCheck
              className="h-4 w-4 text-[#0D9488]"
              aria-hidden="true"
            />
          </div>
          <div className="text-2xl font-bold font-mono text-[#0F172A] tabular-nums mt-2">
            {metrics.scheduled}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Active confirmed &amp; rescheduled visits
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Available Remaining Slots
            </span>
            <Clock className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#0D9488] tabular-nums mt-2">
            {metrics.availableToday}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Open out of {slots.length} slots today ({today})
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Completed Visits
            </span>
            <CheckCircle2
              className="h-4 w-4 text-[#16A34A]"
              aria-hidden="true"
            />
          </div>
          <div className="text-2xl font-bold font-mono text-[#0F172A] tabular-nums mt-2">
            {metrics.completed}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Marked done by front desk
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Rescheduled / Cancelled
            </span>
            <CalendarClock
              className="h-4 w-4 text-amber-600"
              aria-hidden="true"
            />
          </div>
          <div className="text-2xl font-bold font-mono text-[#0F172A] tabular-nums mt-2">
            {metrics.rescheduledOrCancelled}
          </div>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.rescheduled} Rescheduled · {metrics.cancelled} Cancelled
          </p>
        </div>
      </div>

      {/* Daily Slot Breakdown */}
      <section
        aria-label="Daily Slot Breakdown"
        className="bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#E2E8F0]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              Today&apos;s Daily Slot Breakdown
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {today} · 9:00 AM – 5:00 PM
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onNavigateToVoice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Voice Desk</span>
            </button>
            <button
              type="button"
              onClick={onNavigateToSchedule}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Manage Bookings</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {dailyBreakdown.map(({ slot, booking }) => {
            const isOpen = !booking;
            return (
              <div
                key={slot}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <span className="w-20 font-mono text-xs font-semibold text-[#0F172A] tabular-nums shrink-0">
                    {slot}
                  </span>

                  {isOpen ? (
                    <span className="text-xs text-slate-500">
                      Available for booking via Mahek or Schedule Desk
                    </span>
                  ) : (
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[#0F172A]">
                          {booking.patientName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {booking.confirmationId}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 truncate">
                        {booking.reason}
                      </p>
                    </div>
                  )}
                </div>

                <div className="shrink-0">
                  {isOpen ? (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-teal-50 text-[#0F766E] border border-teal-200">
                      Open Slot
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border ${
                        booking.status === "Completed"
                          ? "bg-green-50 text-green-700 border-green-200"
                          : booking.status === "Rescheduled"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}
                    >
                      {booking.status}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
