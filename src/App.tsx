import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  PhoneCall,
  RotateCcw,
  Stethoscope,
} from "lucide-react";
import { ClinicOverviewView } from "./components/ClinicOverviewView";
import { ScheduleBookingsView } from "./components/ScheduleBookingsView";
import { TodaysNextUpCard } from "./components/TodaysNextUpCard";
import { VoiceConsole } from "./components/VoiceConsole";
import {
  MicrophoneAccessError,
  VoiceAudioEngine,
  type AudioLevels,
} from "./lib/audioClient";
import type {
  Appointment,
  DashboardTab,
  ToolName,
  TranscriptEntry,
  VoiceCallStatus,
} from "./types/clinic";

const DEFAULT_SLOTS = [
  "9:00 AM",
  "10:00 AM",
  "11:30 AM",
  "1:00 PM",
  "2:00 PM",
  "3:30 PM",
  "4:30 PM",
];

function formatTimeNow(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatToolSummary(
  name: ToolName,
  result: Record<string, unknown>
): string {
  if (name === "check_availability") {
    const slots = Array.isArray(result.availableSlots)
      ? (result.availableSlots as string[])
      : [];
    const date = typeof result.date === "string" ? result.date : "";
    if (slots.length === 0) {
      return `No open slots remaining on ${date}.`;
    }
    return `${slots.length} open slots on ${date}: ${slots.join(", ")}`;
  }

  if (name === "book_appointment") {
    if (result.success) {
      return typeof result.message === "string"
        ? result.message
        : `Confirmed (${String(result.confirmationId || "")})`;
    }
    return typeof result.error === "string"
      ? result.error
      : "Slot unavailable for booking.";
  }

  if (name === "cancel_appointment") {
    if (result.success) {
      return typeof result.message === "string"
        ? result.message
        : "Appointment cancelled and slot freed.";
    }
    return typeof result.error === "string"
      ? result.error
      : "No matching confirmed appointment found.";
  }

  return "Completed";
}

export default function App() {
  const [activeTab, setActiveTab] = useState<DashboardTab>("voice");
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [today, setToday] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [slots, setSlots] = useState<string[]>(DEFAULT_SLOTS);
  const [isLoadingSchedule, setIsLoadingSchedule] = useState(true);
  const [isResetting, setIsResetting] = useState(false);
  const [scheduleConnected, setScheduleConnected] = useState(false);
  const [recentlyUpdatedIds, setRecentlyUpdatedIds] = useState<Set<string>>(
    new Set()
  );

  const [callStatus, setCallStatus] = useState<VoiceCallStatus>("ready");
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);

  const statusRef = useRef<VoiceCallStatus>("ready");
  const isMutedRef = useRef(false);
  const liveWsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<VoiceAudioEngine | null>(null);
  const userEndedRef = useRef(false);
  const prevAppointmentsRef = useRef<Appointment[]>([]);
  const activeSpeakerRef = useRef<"user" | "assistant" | null>(null);

  const updateCallStatus = useCallback((next: VoiceCallStatus) => {
    statusRef.current = next;
    setCallStatus(next);
  }, []);

  const applySchedulePayload = useCallback(
    (incoming: Appointment[], nextToday?: string, nextSlots?: string[]) => {
      const prevMap = new Map(
        prevAppointmentsRef.current.map((apt) => [apt.id, apt])
      );
      const changedIds: string[] = [];

      if (prevAppointmentsRef.current.length > 0) {
        for (const apt of incoming) {
          const prev = prevMap.get(apt.id);
          if (
            !prev ||
            prev.status !== apt.status ||
            prev.date !== apt.date ||
            prev.timeSlot !== apt.timeSlot
          ) {
            changedIds.push(apt.id);
          }
        }
      }

      prevAppointmentsRef.current = incoming;
      setAppointments(incoming);
      if (nextToday) setToday(nextToday);
      if (nextSlots && nextSlots.length > 0) setSlots(nextSlots);
      setIsLoadingSchedule(false);

      if (changedIds.length > 0) {
        setRecentlyUpdatedIds((curr) => {
          const updated = new Set(curr);
          for (const id of changedIds) updated.add(id);
          return updated;
        });
        window.setTimeout(() => {
          setRecentlyUpdatedIds((curr) => {
            const updated = new Set(curr);
            for (const id of changedIds) updated.delete(id);
            return updated;
          });
        }, 4000);
      }
    },
    []
  );

  // Initial load + persistent /ws/schedule subscription
  useEffect(() => {
    let active = true;
    let scheduleWs: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    fetch("/api/appointments")
      .then((res) => res.json())
      .then((data) => {
        if (active && Array.isArray(data.appointments)) {
          applySchedulePayload(data.appointments, data.today, data.slots);
        }
      })
      .catch(() => {
        if (active) setIsLoadingSchedule(false);
      });

    const connectScheduleWs = () => {
      if (!active) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/schedule`);
      scheduleWs = ws;

      ws.onopen = () => {
        if (active) setScheduleConnected(true);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "appointments" && Array.isArray(msg.appointments)) {
            applySchedulePayload(msg.appointments, msg.today, msg.slots);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setScheduleConnected(false);
        reconnectTimer = window.setTimeout(connectScheduleWs, 2500);
      };
    };

    connectScheduleWs();

    return () => {
      active = false;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      scheduleWs?.close();
    };
  }, [applySchedulePayload]);

  const appendSpeechChunk = useCallback(
    (role: "user" | "assistant", chunkText: string) => {
      const cleaned = chunkText;
      if (!cleaned.trim()) return;

      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (
          activeSpeakerRef.current === role &&
          last &&
          last.role === role
        ) {
          const needsSpace =
            !last.text.endsWith(" ") &&
            !cleaned.startsWith(" ") &&
            !/^[.,!?;:'")\]-]/.test(cleaned);
          const merged = `${last.text}${needsSpace ? " " : ""}${cleaned}`;
          return [
            ...prev.slice(0, -1),
            { ...last, text: merged },
          ];
        }

        activeSpeakerRef.current = role;
        return [
          ...prev,
          {
            id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role,
            text: cleaned.trimStart(),
            timestamp: formatTimeNow(),
          },
        ];
      });
    },
    []
  );

  const cleanupVoiceResources = useCallback(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.dispose();
      audioEngineRef.current = null;
    }
    if (liveWsRef.current) {
      const ws = liveWsRef.current;
      liveWsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    activeSpeakerRef.current = null;
  }, []);

  const handleEndCall = useCallback(() => {
    userEndedRef.current = true;
    const ws = liveWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "end_call" }));
      } catch {
        // Ignore send errors on close
      }
    }
    cleanupVoiceResources();
    setIsMuted(false);
    isMutedRef.current = false;
    setErrorMessage(null);
    updateCallStatus("ready");
  }, [cleanupVoiceResources, updateCallStatus]);

  const handleStartCall = useCallback(async () => {
    cleanupVoiceResources();
    userEndedRef.current = false;
    setIsMuted(false);
    isMutedRef.current = false;
    setErrorMessage(null);
    updateCallStatus("connecting");

    const engine = new VoiceAudioEngine();
    audioEngineRef.current = engine;

    const audioBufferQueue: string[] = [];
    let isWsReady = false;

    try {
      await engine.startCapture((base64Pcm) => {
        const ws = liveWsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && isWsReady) {
          ws.send(JSON.stringify({ type: "audio", data: base64Pcm }));
        } else if (audioBufferQueue.length < 15) {
          audioBufferQueue.push(base64Pcm);
        }
      });
    } catch (err) {
      cleanupVoiceResources();
      if (err instanceof MicrophoneAccessError) {
        setErrorMessage(err.message);
        updateCallStatus(
          err.code === "permission_denied" ? "mic_blocked" : "error"
        );
      } else {
        setErrorMessage("Could not start microphone capture.");
        updateCallStatus("error");
      }
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
    liveWsRef.current = ws;

    ws.onopen = () => {
      // Wait for server session_ready before flushing mic chunks
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          data?: string;
          text?: string;
          id?: string;
          name?: ToolName;
          args?: Record<string, unknown>;
          result?: Record<string, unknown>;
          message?: string;
          reason?: string;
        };

        if (msg.type === "session_ready") {
          isWsReady = true;
          updateCallStatus("listening");
          while (audioBufferQueue.length > 0) {
            const chunk = audioBufferQueue.shift();
            if (chunk && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "audio", data: chunk }));
            }
          }
          return;
        }

        if (msg.type === "audio" && msg.data) {
          if (statusRef.current !== "executing_tool") {
            updateCallStatus("ai_speaking");
          }
          audioEngineRef.current?.playPcmChunk(msg.data, () => {
            if (statusRef.current === "ai_speaking") {
              updateCallStatus("listening");
            }
          });
          return;
        }

        if (msg.type === "interrupted") {
          audioEngineRef.current?.stopPlaybackImmediately();
          activeSpeakerRef.current = null;
          if (
            statusRef.current === "ai_speaking" ||
            statusRef.current === "executing_tool"
          ) {
            updateCallStatus("listening");
          }
          return;
        }

        if (msg.type === "input_transcript" && msg.text) {
          appendSpeechChunk("user", msg.text);
          return;
        }

        if (msg.type === "output_transcript" && msg.text) {
          appendSpeechChunk("assistant", msg.text);
          return;
        }

        if (msg.type === "turn_complete") {
          activeSpeakerRef.current = null;
          const levels = audioEngineRef.current?.getLevels();
          if (!levels?.isAiPlaying && statusRef.current === "ai_speaking") {
            updateCallStatus("listening");
          }
          return;
        }

        if (msg.type === "tool_call" && msg.name) {
          activeSpeakerRef.current = null;
          updateCallStatus("executing_tool");
          const toolEntryId = msg.id || `tool-${Date.now()}`;
          setTranscript((prev) => [
            ...prev,
            {
              id: toolEntryId,
              role: "tool",
              text: msg.name as string,
              timestamp: formatTimeNow(),
              toolName: msg.name,
              toolArgs: msg.args,
              toolStatus: "running",
            },
          ]);
          return;
        }

        if (msg.type === "tool_result" && msg.name) {
          const resultObj = msg.result ?? {};
          const failed = resultObj.success === false;
          const summary = formatToolSummary(msg.name, resultObj);

          setTranscript((prev) =>
            prev.map((item) => {
              if (
                item.role === "tool" &&
                ((msg.id && item.id === msg.id) ||
                  (!msg.id && item.toolName === msg.name && item.toolStatus === "running"))
              ) {
                return {
                  ...item,
                  toolStatus: failed ? "failed" : "success",
                  toolSummary: summary,
                };
              }
              return item;
            })
          );

          const levels = audioEngineRef.current?.getLevels();
          updateCallStatus(levels?.isAiPlaying ? "ai_speaking" : "listening");
          return;
        }

        if (msg.type === "error") {
          setErrorMessage(
            msg.message || "The voice service encountered an error."
          );
          updateCallStatus("error");
          cleanupVoiceResources();
          return;
        }

        if (msg.type === "session_closed" && !userEndedRef.current) {
          setErrorMessage(
            msg.reason ||
              "The voice session ended. Click Reconnect to start a new call."
          );
          updateCallStatus("disconnected");
          cleanupVoiceResources();
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onerror = () => {
      if (!userEndedRef.current) {
        setErrorMessage(
          "WebSocket connection was interrupted. Click Reconnect to start a new voice call."
        );
        updateCallStatus("error");
        cleanupVoiceResources();
      }
    };

    ws.onclose = () => {
      if (
        !userEndedRef.current &&
        statusRef.current !== "error" &&
        statusRef.current !== "mic_blocked" &&
        statusRef.current !== "ready"
      ) {
        setErrorMessage(
          "Voice connection closed. You can restart the call anytime."
        );
        updateCallStatus("disconnected");
        cleanupVoiceResources();
      }
    };
  }, [appendSpeechChunk, cleanupVoiceResources, updateCallStatus]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    audioEngineRef.current?.setMuted(nextMuted);
  }, []);

  const handleResetDemoData = useCallback(async () => {
    setIsResetting(true);
    try {
      const res = await fetch("/api/appointments/reset", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.appointments)) {
          applySchedulePayload(data.appointments, data.today, data.slots);
        }
      }
    } finally {
      setIsResetting(false);
    }
  }, [applySchedulePayload]);

  const handleUpdateStatus = useCallback(
    async (
      id: string,
      status: "Completed" | "Cancelled"
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch(`/api/appointments/${encodeURIComponent(id)}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data?.error || "Status update failed." };
        }
        if (Array.isArray(data.appointments)) {
          applySchedulePayload(data.appointments, data.today, data.slots);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while updating status." };
      }
    },
    [applySchedulePayload]
  );

  const handleReschedule = useCallback(
    async (
      id: string,
      date: string,
      timeSlot: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch(
          `/api/appointments/${encodeURIComponent(id)}/reschedule`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ date, timeSlot }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data?.error || "Reschedule failed." };
        }
        if (Array.isArray(data.appointments)) {
          applySchedulePayload(data.appointments, data.today, data.slots);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while rescheduling." };
      }
    },
    [applySchedulePayload]
  );

  const getLevels = useCallback((): AudioLevels => {
    if (!audioEngineRef.current) {
      return {
        inputLevel: 0,
        outputLevel: 0,
        isAiPlaying: false,
        spectrum: new Array<number>(24).fill(0),
      };
    }
    return audioEngineRef.current.getLevels();
  }, []);

  useEffect(() => {
    return () => {
      cleanupVoiceResources();
    };
  }, [cleanupVoiceResources]);

  const isVoiceCallActive =
    callStatus === "connecting" ||
    callStatus === "listening" ||
    callStatus === "ai_speaking" ||
    callStatus === "executing_tool";

  const navItems: Array<{
    id: DashboardTab;
    label: string;
    icon: typeof PhoneCall;
  }> = [
    { id: "voice", label: "Voice Desk", icon: PhoneCall },
    { id: "schedule", label: "Schedule & Bookings", icon: CalendarDays },
    { id: "overview", label: "Clinic Overview", icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Header Bar */}
      <header className="bg-white border-b border-[#E2E8F0] px-4 sm:px-6 py-3">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4">
          {/* Zone 1: Clinic Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 border border-teal-200 text-[#0D9488] shrink-0">
              <Stethoscope className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
              City General Dental Care
            </h1>
          </div>

          {/* Zone 2: Desktop Multi-Page Navigation Tabs */}
          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "bg-white text-[#0F172A] shadow-xs"
                      : "text-slate-600 hover:text-[#0F172A]"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      isActive ? "text-[#0D9488]" : "text-slate-500"
                    }`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                  {item.id === "voice" && isVoiceCallActive && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#0D9488]"
                      title="Active voice call in progress"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Live Sync Dot & Reset Demo Data */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 whitespace-nowrap">
              <span
                className={`h-2 w-2 rounded-full ${
                  scheduleConnected ? "bg-[#16A34A]" : "bg-amber-500"
                }`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">
                {scheduleConnected ? "Live" : "Connecting..."}
              </span>
            </div>

            <button
              type="button"
              onClick={handleResetDemoData}
              disabled={isResetting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-medium text-[#0F172A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488] cursor-pointer"
            >
              <RotateCcw
                className={`h-3.5 w-3.5 text-slate-600 ${
                  isResetting ? "animate-spin" : ""
                }`}
                aria-hidden="true"
              />
              <span>{isResetting ? "Resetting..." : "Reset Demo Data"}</span>
            </button>
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <nav
          aria-label="Mobile sections"
          className="md:hidden mt-3 flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    isActive ? "text-[#0D9488]" : "text-slate-500"
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content Views */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {/* Voice Desk View (kept mounted so live call & canvas persist across tab switches) */}
        <div
          className={
            activeTab === "voice"
              ? "grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
              : "hidden"
          }
        >
          <div className="lg:col-span-7">
            <VoiceConsole
              status={callStatus}
              isMuted={isMuted}
              errorMessage={errorMessage}
              transcript={transcript}
              getLevels={getLevels}
              onStartCall={handleStartCall}
              onEndCall={handleEndCall}
              onToggleMute={handleToggleMute}
              onClearTranscript={() => setTranscript([])}
            />
          </div>

          <div className="lg:col-span-5">
            <TodaysNextUpCard
              appointments={appointments}
              today={today}
              slots={slots}
              onNavigateToSchedule={() => setActiveTab("schedule")}
            />
          </div>
        </div>

        {/* Schedule & Bookings Management View */}
        {activeTab === "schedule" && (
          <ScheduleBookingsView
            appointments={appointments}
            today={today}
            slots={slots}
            recentlyUpdatedIds={recentlyUpdatedIds}
            isLoading={isLoadingSchedule}
            onUpdateStatus={handleUpdateStatus}
            onReschedule={handleReschedule}
          />
        )}

        {/* Clinic Overview Analytics View */}
        {activeTab === "overview" && (
          <ClinicOverviewView
            appointments={appointments}
            today={today}
            slots={slots}
            onNavigateToVoice={() => setActiveTab("voice")}
            onNavigateToSchedule={() => setActiveTab("schedule")}
          />
        )}
      </main>
    </div>
  );
}
