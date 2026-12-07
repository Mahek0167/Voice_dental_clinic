import { useMemo } from "react";
import { ArrowRight, Calendar, Clock } from "lucide-react";
import type { Appointment } from "../types/clinic";

interface TodaysNextUpCardProps {
  appointments: Appointment[];
  today: string;
  slots: string[];
  onNavigateToSchedule: () => void;
}

export function TodaysNextUpCard({
  appointments,
  today,
  slots,
  onNavigateToSchedule,
}: TodaysNextUpCardProps) {
  const todaysAppointments = useMemo(
    () =>
      appointments.filter(
        (apt) =>
          apt.date === today &&
          (apt.status === "Confirmed" || apt.status === "Rescheduled")
      ),
    [appointments, today]
  );

  const occupiedTodaySlots = useMemo(() => {
    const set = new Set<string>();
    for (const apt of appointments) {
      if (apt.date === today && apt.status !== "Cancelled") {
        set.add(apt.timeSlot);
      }
    }
    return set;
  }, [appointments, today]);

  const openSlotsToday = useMemo(
    () => slots.filter((slot) => !occupiedTodaySlots.has(slot)),
    [slots, occupiedTodaySlots]
  );

  return (
    <section
      aria-label="Today's Next Up"
      className="flex flex-col bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden lg:h-[calc(100vh-116px)] lg:min-h-[640px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0]">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            Today&apos;s Next Up
          </h2>
          <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
            {today} · {todaysAppointments.length} Upcoming ·{" "}
            {openSlotsToday.length} Open
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigateToSchedule}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-medium text-[#0D9488] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Manage All</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Upcoming List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 thin-scrollbar">
        {todaysAppointments.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <Calendar
              className="h-8 w-8 text-slate-300 mb-2"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              No upcoming visits left today
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Ask Mahek to book a new patient into any of the open slots below.
            </p>
          </div>
        ) : (
          todaysAppointments.map((apt) => {
            const isRescheduled = apt.status === "Rescheduled";
            return (
              <div
                key={apt.id}
                className="flex items-start justify-between gap-4 px-5 py-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-[#0F172A] truncate">
                      {apt.patientName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {apt.confirmationId}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 truncate">
                    {apt.reason}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#0F172A] tabular-nums">
                    <Clock className="h-3 w-3 text-[#0D9488]" aria-hidden="true" />
                    <span>{apt.timeSlot}</span>
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                      isRescheduled
                        ? "bg-amber-50 text-amber-700 border-amber-200"
                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                    }`}
                  >
                    {apt.status}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Compact Remaining Open Slots Strip */}
      <div className="px-5 py-4 border-t border-[#E2E8F0] bg-slate-50/50">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold text-slate-700">
            Remaining Open Slots Today
          </span>
          <span className="text-xs font-mono text-[#0D9488] font-medium tabular-nums">
            {openSlotsToday.length} of {slots.length}
          </span>
        </div>

        {openSlotsToday.length === 0 ? (
          <p className="text-xs text-slate-500">
            All slots for today are currently booked.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {openSlotsToday.map((slot) => (
              <span
                key={slot}
                className="px-2.5 py-1 rounded-md border border-teal-200 bg-teal-50/70 font-mono text-xs text-[#0F766E] tabular-nums"
              >
                {slot}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
