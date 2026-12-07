import { useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import type { Appointment, AppointmentStatus } from "../types/clinic";

type StatusFilter =
  | "all"
  | "upcoming"
  | "completed"
  | "rescheduled"
  | "cancelled";

interface ScheduleBookingsViewProps {
  appointments: Appointment[];
  today: string;
  slots: string[];
  recentlyUpdatedIds: Set<string>;
  isLoading: boolean;
  onUpdateStatus: (
    id: string,
    status: "Completed" | "Cancelled"
  ) => Promise<{ ok: boolean; error?: string }>;
  onReschedule: (
    id: string,
    date: string,
    timeSlot: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const STATUS_BADGE_MAP: Record<
  AppointmentStatus,
  { className: string; label: string }
> = {
  Confirmed: {
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "Confirmed",
  },
  Completed: {
    className: "bg-green-50 text-green-700 border-green-200",
    label: "Completed",
  },
  Rescheduled: {
    className: "bg-amber-50 text-amber-800 border-amber-200",
    label: "Rescheduled",
  },
  Cancelled: {
    className: "bg-red-50 text-red-700 border-red-200",
    label: "Cancelled",
  },
};

function StatusBadgeIcon({ status }: { status: AppointmentStatus }) {
  if (status === "Cancelled") {
    return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "Rescheduled") {
    return <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function ScheduleBookingsView({
  appointments,
  today,
  slots,
  recentlyUpdatedIds,
  isLoading,
  onUpdateStatus,
  onReschedule,
}: ScheduleBookingsViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(
    null
  );
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleSlot, setRescheduleSlot] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSavingReschedule, setIsSavingReschedule] = useState(false);

  const counts = useMemo(() => {
    let upcoming = 0;
    let completed = 0;
    let rescheduled = 0;
    let cancelled = 0;
    for (const apt of appointments) {
      if (apt.status === "Confirmed") upcoming++;
      else if (apt.status === "Rescheduled") {
        upcoming++;
        rescheduled++;
      } else if (apt.status === "Completed") completed++;
      else if (apt.status === "Cancelled") cancelled++;
    }
    return {
      all: appointments.length,
      upcoming,
      completed,
      rescheduled,
      cancelled,
    };
  }, [appointments]);

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appointments.filter((apt) => {
      if (
        statusFilter === "upcoming" &&
        apt.status !== "Confirmed" &&
        apt.status !== "Rescheduled"
      ) {
        return false;
      }
      if (statusFilter === "completed" && apt.status !== "Completed") {
        return false;
      }
      if (statusFilter === "rescheduled" && apt.status !== "Rescheduled") {
        return false;
      }
      if (statusFilter === "cancelled" && apt.status !== "Cancelled") {
        return false;
      }

      if (!q) return true;
      return (
        apt.patientName.toLowerCase().includes(q) ||
        apt.reason.toLowerCase().includes(q) ||
        apt.confirmationId.toLowerCase().includes(q) ||
        apt.date.toLowerCase().includes(q) ||
        apt.timeSlot.toLowerCase().includes(q)
      );
    });
  }, [appointments, statusFilter, searchQuery]);

  // Slots occupied on the selected reschedule date (excluding the target appointment itself)
  const occupiedSlotsForModalDate = useMemo(() => {
    if (!rescheduleTarget || !rescheduleDate) return new Set<string>();
    const set = new Set<string>();
    for (const apt of appointments) {
      if (
        apt.id !== rescheduleTarget.id &&
        apt.date === rescheduleDate &&
        apt.status !== "Cancelled"
      ) {
        set.add(apt.timeSlot);
      }
    }
    return set;
  }, [appointments, rescheduleTarget, rescheduleDate]);

  const handleStatusChange = async (
    id: string,
    nextStatus: "Completed" | "Cancelled"
  ) => {
    setActionError(null);
    setBusyId(id);
    try {
      const res = await onUpdateStatus(id, nextStatus);
      if (!res.ok) {
        setActionError(res.error || "Could not update appointment status.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const openRescheduleModal = (apt: Appointment) => {
    setActionError(null);
    setModalError(null);
    setRescheduleTarget(apt);
    setRescheduleDate(apt.date);
    setRescheduleSlot(apt.timeSlot);
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget) return;
    setModalError(null);
    setIsSavingReschedule(true);
    try {
      const res = await onReschedule(
        rescheduleTarget.id,
        rescheduleDate,
        rescheduleSlot
      );
      if (!res.ok) {
        setModalError(res.error || "Could not reschedule appointment.");
        return;
      }
      setRescheduleTarget(null);
    } finally {
      setIsSavingReschedule(false);
    }
  };

  const filterTabs: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "upcoming", label: "Upcoming", count: counts.upcoming },
    { id: "completed", label: "Completed", count: counts.completed },
    { id: "rescheduled", label: "Rescheduled", count: counts.rescheduled },
    { id: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  return (
    <section
      aria-label="Schedule and Bookings Management"
      className="flex flex-col bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden min-h-[calc(100vh-116px)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#E2E8F0]">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            Schedule &amp; Bookings Management
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Update visit statuses, reschedule slots, or cancel bookings—changes sync instantly with Mahek
          </p>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-slate-100 bg-slate-50/40">
        <div
          role="tablist"
          aria-label="Filter appointments by status"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-xs">
          <Search
            className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patient, reason, or ID..."
            aria-label="Search appointments"
            className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D9488]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Action Error */}
      {actionError && (
        <div
          role="alert"
          className="mx-6 mt-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-700 hover:text-red-900 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Full Schedule Table */}
      <div className="flex-1 overflow-auto thin-scrollbar">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-12 rounded-md bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : filteredAppointments.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-14 px-6">
            <p className="text-sm font-medium text-slate-700">
              No appointments in this view
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              Try switching status filters or start a call with Mahek on the Voice Desk to schedule a visit.
            </p>
            {(statusFilter !== "all" || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  setSearchQuery("");
                }}
                className="mt-3 px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Show All Appointments
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-[#E2E8F0] z-10">
              <tr className="text-xs font-semibold text-slate-500">
                <th scope="col" className="py-3 pl-6 pr-4">
                  Patient Name
                </th>
                <th scope="col" className="py-3 px-4">
                  Date
                </th>
                <th scope="col" className="py-3 px-4">
                  Time Slot
                </th>
                <th scope="col" className="py-3 px-4">
                  Visit Reason
                </th>
                <th scope="col" className="py-3 px-4">
                  Status
                </th>
                <th scope="col" className="py-3 pl-4 pr-6 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredAppointments.map((apt) => {
                const badge = STATUS_BADGE_MAP[apt.status];
                const isRecent = recentlyUpdatedIds.has(apt.id);
                const isBusy = busyId === apt.id;
                const isActionable = apt.status === "Confirmed";

                return (
                  <motion.tr
                    key={apt.id}
                    initial={isRecent ? { backgroundColor: "#CCFBF1" } : false}
                    animate={{
                      backgroundColor: isRecent ? "#F0FDFA" : "#FFFFFF",
                    }}
                    transition={{ duration: 0.4 }}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3.5 pl-6 pr-4 align-middle">
                      <div className="font-medium text-[#0F172A]">
                        {apt.patientName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
                        {apt.confirmationId}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 align-middle font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {apt.date === today ? `${apt.date} (Today)` : apt.date}
                    </td>
                    <td className="py-3.5 px-4 align-middle font-mono text-xs font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                      {apt.timeSlot}
                    </td>
                    <td className="py-3.5 px-4 align-middle text-xs text-slate-600 max-w-[240px]">
                      {apt.reason}
                    </td>
                    <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${badge.className}`}
                      >
                        <StatusBadgeIcon status={apt.status} />
                        <span>{badge.label}</span>
                      </span>
                    </td>
                    <td className="py-3.5 pl-4 pr-6 align-middle text-right whitespace-nowrap">
                      {isActionable ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(apt.id, "Completed")}
                            title="Mark appointment as completed"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-xs font-medium text-emerald-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Done</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openRescheduleModal(apt)}
                            title="Reschedule date or time slot"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-xs font-medium text-amber-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <CalendarClock className="h-3 w-3" aria-hidden="true" />
                            <span>Reschedule</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(apt.id, "Cancelled")}
                            title="Cancel appointment and free time slot"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 bg-red-50/70 hover:bg-red-100 text-xs font-medium text-red-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">
                          {apt.status}
                        </span>
                      )}
                    </td>
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reschedule-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-[#E2E8F0] shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
              <div>
                <h3
                  id="reschedule-modal-title"
                  className="text-sm font-semibold text-[#0F172A]"
                >
                  Reschedule Appointment
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {rescheduleTarget.patientName} ·{" "}
                  <span className="font-mono">
                    {rescheduleTarget.confirmationId}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="reschedule-date"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  New Date
                </label>
                <input
                  id="reschedule-date"
                  type="date"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0D9488]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Select Time Slot
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Booked slots are disabled
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((slot) => {
                    const isTaken = occupiedSlotsForModalDate.has(slot);
                    const isSelected = rescheduleSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={isTaken}
                        onClick={() => setRescheduleSlot(slot)}
                        className={`px-2.5 py-2 rounded-lg border font-mono text-xs transition-colors tabular-nums ${
                          isTaken
                            ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed line-through"
                            : isSelected
                              ? "border-[#0D9488] bg-[#0D9488] text-white font-medium cursor-pointer"
                              : "border-[#E2E8F0] bg-white hover:bg-teal-50/60 text-[#0F172A] cursor-pointer"
                        }`}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {modalError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[#E2E8F0] bg-slate-50/50">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isSavingReschedule ||
                  !rescheduleDate ||
                  !rescheduleSlot ||
                  occupiedSlotsForModalDate.has(rescheduleSlot)
                }
                onClick={handleConfirmReschedule}
                className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSavingReschedule ? "Saving..." : "Confirm Reschedule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
