import { useEffect, useRef } from "react";
import {
  AlertCircle,
  CalendarCheck,
  CalendarSearch,
  CalendarX,
  CheckCircle2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  RefreshCw,
  Trash2,
  Volume2,
  Wrench,
} from "lucide-react";
import { CircularVisualizer } from "./CircularVisualizer";
import type { AudioLevels } from "../lib/audioClient";
import type { ToolName, TranscriptEntry, VoiceCallStatus } from "../types/clinic";

interface VoiceConsoleProps {
  status: VoiceCallStatus;
  isMuted: boolean;
  errorMessage: string | null;
  transcript: TranscriptEntry[];
  getLevels: () => AudioLevels;
  onStartCall: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onClearTranscript: () => void;
}

const STATUS_CONFIG: Record<
  VoiceCallStatus,
  { label: string; pillClass: string }
> = {
  ready: {
    label: "Ready",
    pillClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  connecting: {
    label: "Connecting",
    pillClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  listening: {
    label: "Listening",
    pillClass: "bg-teal-50 text-[#0F766E] border-teal-200",
  },
  ai_speaking: {
    label: "Mahek Speaking",
    pillClass: "bg-teal-600/10 text-[#0F766E] border-teal-300",
  },
  executing_tool: {
    label: "Updating Schedule",
    pillClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  disconnected: {
    label: "Disconnected",
    pillClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  mic_blocked: {
    label: "Mic Blocked",
    pillClass: "bg-red-50 text-red-700 border-red-200",
  },
  error: {
    label: "Connection Error",
    pillClass: "bg-red-50 text-red-700 border-red-200",
  },
};

function ToolIcon({ name }: { name?: ToolName }) {
  if (name === "check_availability") {
    return (
      <CalendarSearch
        className="h-3.5 w-3.5 text-[#0D9488] shrink-0"
        aria-hidden="true"
      />
    );
  }
  if (name === "book_appointment") {
    return (
      <CalendarCheck
        className="h-3.5 w-3.5 text-[#16A34A] shrink-0"
        aria-hidden="true"
      />
    );
  }
  if (name === "cancel_appointment") {
    return (
      <CalendarX
        className="h-3.5 w-3.5 text-[#DC2626] shrink-0"
        aria-hidden="true"
      />
    );
  }
  return <Wrench className="h-3.5 w-3.5 text-slate-600 shrink-0" aria-hidden="true" />;
}

function StatusIcon({ status }: { status: VoiceCallStatus }) {
  switch (status) {
    case "listening":
      return <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "ai_speaking":
      return <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "executing_tool":
      return <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "connecting":
      return <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "mic_blocked":
    case "error":
      return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function VoiceConsole({
  status,
  isMuted,
  errorMessage,
  transcript,
  getLevels,
  onStartCall,
  onEndCall,
  onToggleMute,
  onClearTranscript,
}: VoiceConsoleProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isActiveCall =
    status === "connecting" ||
    status === "listening" ||
    status === "ai_speaking" ||
    status === "executing_tool";

  const statusMeta = STATUS_CONFIG[status];

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript]);

  const getGuidanceText = () => {
    if (status === "connecting") {
      return "Connecting you to Mahek at City General Dental Care...";
    }
    if (status === "ai_speaking") {
      return "Mahek is speaking. Speak anytime to interrupt.";
    }
    if (status === "executing_tool") {
      return "Checking or updating the clinic appointment schedule...";
    }
    if (status === "listening") {
      return isMuted
        ? "Microphone is muted. Unmute to speak with Mahek."
        : "Listening. Ask about open slots, book an appointment, or cancel.";
    }
    if (status === "mic_blocked") {
      return "Allow microphone access in your browser to call Mahek.";
    }
    return "Tap Start Call to speak directly with Mahek, our front-desk receptionist.";
  };

  return (
    <section
      aria-label="Mahek Voice Console"
      className="flex flex-col bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden lg:h-[calc(100vh-116px)] lg:min-h-[640px]"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0]">
        <div>
          <h2 className="text-base font-semibold text-[#0F172A]">
            Mahek Voice Console
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Front-desk receptionist · Instant voice scheduling
          </p>
        </div>

        <div
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 ${statusMeta.pillClass}`}
        >
          <StatusIcon status={status} />
          <span>{statusMeta.label}</span>
        </div>
      </div>

      {/* Pulse Ring Visualizer & Controls */}
      <div className="flex flex-col items-center px-5 pt-4 pb-5 border-b border-slate-100 bg-slate-50/40">
        <CircularVisualizer
          status={status}
          isMuted={isMuted}
          getLevels={getLevels}
        />

        <p className="text-xs text-slate-600 text-center max-w-sm mt-1.5 leading-relaxed">
          {getGuidanceText()}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
          {!isActiveCall ? (
            <button
              type="button"
              onClick={onStartCall}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488] cursor-pointer"
            >
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {status === "disconnected" || status === "error"
                  ? "Restart Call"
                  : "Start Call"}
              </span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={isMuted}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 cursor-pointer ${
                  isMuted
                    ? "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {isMuted ? (
                  <>
                    <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Unmute</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Mute</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onEndCall}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626] cursor-pointer"
              >
                <PhoneOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>End Call</span>
              </button>
            </>
          )}
        </div>

        {/* Microphone Permission Error Banner */}
        {status === "mic_blocked" && (
          <div
            role="alert"
            className="w-full mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="font-semibold">Microphone Access Blocked</p>
                <p className="text-red-800 leading-relaxed">
                  {errorMessage ||
                    "Your browser denied microphone access for this call."}
                </p>
                <ol className="list-decimal list-inside text-red-800 space-y-0.5 pt-0.5">
                  <li>Click the lock or site-settings icon in your browser address bar.</li>
                  <li>Set Microphone permission to Allow for this page.</li>
                  <li>Click Retry Microphone below to start the call.</li>
                </ol>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onStartCall}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-red-300 text-red-800 hover:bg-red-100 font-medium transition-colors cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry Microphone</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Disconnect / Connection Error Banner */}
        {(status === "error" || (status === "disconnected" && errorMessage)) && (
          <div
            role="alert"
            className="w-full mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertCircle
                  className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">
                    {status === "error" ? "Call Interrupted" : "Call Disconnected"}
                  </p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onStartCall}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Reconnect</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Chat-Bubble Transcript */}
      <div className="flex flex-col flex-1 min-h-0">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h3 className="text-xs font-semibold text-slate-700 tracking-tight">
            Conversation Transcript
          </h3>
          {transcript.length > 0 && (
            <button
              type="button"
              onClick={onClearTranscript}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-3 thin-scrollbar"
        >
          {transcript.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-6 px-4">
              <p className="text-sm font-medium text-slate-700">
                Ready for your call
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                Try saying: &ldquo;What times are open today?&rdquo; or &ldquo;Book a dental cleaning for Ananya Gupta today at 2:00 PM.&rdquo;
              </p>
            </div>
          ) : (
            transcript.map((entry) => {
              if (entry.role === "tool") {
                return (
                  <div key={entry.id} className="flex justify-center">
                    <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-600 max-w-full">
                      <ToolIcon name={entry.toolName} />
                      <span className="font-mono font-medium text-slate-800 shrink-0">
                        {entry.toolName}
                      </span>
                      {entry.toolSummary && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="truncate">{entry.toolSummary}</span>
                        </>
                      )}
                      {entry.toolStatus === "running" && (
                        <span className="text-[#0D9488] font-medium shrink-0">
                          Running...
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              const isUser = entry.role === "user";
              return (
                <div
                  key={entry.id}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1 px-1">
                    <span className="font-medium text-slate-700">
                      {isUser ? "You" : "Mahek"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {entry.timestamp}
                    </span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                      isUser
                        ? "bg-[#0D9488] text-white rounded-br-sm"
                        : "bg-slate-100 text-[#0F172A] rounded-bl-sm"
                    }`}
                  >
                    {entry.text}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
