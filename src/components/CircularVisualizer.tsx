import { useEffect, useRef } from "react";
import { Mic, MicOff, PhoneCall, Volume2, Wrench } from "lucide-react";
import type { VoiceCallStatus } from "../types/clinic";
import type { AudioLevels } from "../lib/audioClient";

interface CircularVisualizerProps {
  status: VoiceCallStatus;
  isMuted: boolean;
  getLevels: () => AudioLevels;
}

export function CircularVisualizer({
  status,
  isMuted,
  getLevels,
}: CircularVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef(status);
  const isMutedRef = useRef(isMuted);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let animId = 0;
    let phase = 0;
    let smoothedLevel = 0;

    const size = 240;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const draw = () => {
      const currentStatus = statusRef.current;
      const muted = isMutedRef.current;
      const levels = getLevels();

      const rawLevel =
        currentStatus === "ai_speaking" || levels.isAiPlaying
          ? levels.outputLevel
          : currentStatus === "listening" && !muted
            ? levels.inputLevel
            : 0;

      smoothedLevel += (rawLevel - smoothedLevel) * 0.22;
      if (!prefersReducedMotion) {
        phase +=
          currentStatus === "connecting"
            ? 0.06
            : currentStatus === "executing_tool"
              ? 0.05
              : 0.025 + smoothedLevel * 0.05;
      }

      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = 64;

      // Medical teal pulse ring palette (crimson on error/blocked)
      let primaryRgb = "13, 148, 136"; // Teal #0D9488
      let secondaryRgb = "20, 184, 166"; // Teal #14B8A6
      if (currentStatus === "mic_blocked" || currentStatus === "error") {
        primaryRgb = "220, 38, 38";
        secondaryRgb = "239, 68, 68";
      } else if (currentStatus === "executing_tool") {
        primaryRgb = "13, 148, 136";
        secondaryRgb = "15, 118, 110";
      }

      // Soft outer halo glow
      const glowRadius = baseRadius + 34 + smoothedLevel * 24;
      const gradient = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.55,
        cx,
        cy,
        glowRadius
      );
      const glowAlpha =
        currentStatus === "ready" || currentStatus === "disconnected"
          ? 0.09
          : 0.16 + smoothedLevel * 0.28;
      gradient.addColorStop(0, `rgba(${primaryRgb}, ${glowAlpha})`);
      gradient.addColorStop(0.65, `rgba(${secondaryRgb}, ${glowAlpha * 0.45})`);
      gradient.addColorStop(1, `rgba(${primaryRgb}, 0)`);

      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();

      // Expanding teal pulse ring
      const pulseCycle = prefersReducedMotion ? 0 : (phase * 0.55) % 1;
      const pulseRadius =
        baseRadius +
        14 +
        (currentStatus === "ready" || currentStatus === "disconnected"
          ? 8
          : pulseCycle * 26 + smoothedLevel * 12);
      const pulseOpacity =
        currentStatus === "ready" || currentStatus === "disconnected"
          ? 0.16
          : Math.max(0.05, (1 - pulseCycle) * 0.35 + smoothedLevel * 0.25);

      ctx.beginPath();
      ctx.arc(cx, cy, pulseRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${primaryRgb}, ${pulseOpacity})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Organic circular waveform ring
      const points = 72;
      const isLive =
        currentStatus === "listening" ||
        currentStatus === "ai_speaking" ||
        currentStatus === "executing_tool" ||
        currentStatus === "connecting";

      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const specIdx = Math.floor((i / points) * levels.spectrum.length) % levels.spectrum.length;
        const specVal = levels.spectrum[specIdx] || 0;

        let waveOffset = 0;
        if (isLive && !prefersReducedMotion) {
          const harmonic1 = Math.sin(angle * 4 + phase * 2.2);
          const harmonic2 = Math.cos(angle * 7 - phase * 1.6);
          const amp =
            currentStatus === "executing_tool"
              ? 3.5
              : currentStatus === "connecting"
                ? 2.2
                : 2 + smoothedLevel * 12 + specVal * 9;
          waveOffset = (harmonic1 * 0.6 + harmonic2 * 0.4) * amp;
        } else if (currentStatus === "ready" && !prefersReducedMotion) {
          waveOffset = Math.sin(angle * 3 + phase) * 1.2;
        }

        const r = baseRadius + 4 + waveOffset;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(${primaryRgb}, ${isLive ? 0.78 : 0.35})`;
      ctx.lineWidth = isLive ? 2.25 : 1.5;
      ctx.stroke();

      // Inner radial harmonic bars when active
      if (isLive && !muted && currentStatus !== "connecting") {
        const barCount = 36;
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
          const specIdx = Math.floor((i / barCount) * levels.spectrum.length);
          const specVal = levels.spectrum[specIdx] || 0;
          const barLen =
            3 +
            smoothedLevel * 12 +
            specVal * 14 +
            (prefersReducedMotion ? 0 : Math.sin(phase * 3 + i * 0.6) * 2);

          const innerR = baseRadius - 3;
          const outerR = innerR + Math.max(2, barLen);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
          ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
          ctx.strokeStyle = `rgba(${primaryRgb}, ${0.35 + specVal * 0.55})`;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.stroke();
        }
      }

      // Core disc
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius - 6, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = `rgba(${primaryRgb}, 0.25)`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [getLevels]);

  const renderCenterIcon = () => {
    if (status === "mic_blocked" || status === "error") {
      return <MicOff className="h-7 w-7 text-[#DC2626]" aria-hidden="true" />;
    }
    if (isMuted) {
      return <MicOff className="h-7 w-7 text-[#64748B]" aria-hidden="true" />;
    }
    if (status === "executing_tool") {
      return <Wrench className="h-6 w-6 text-[#0D9488]" aria-hidden="true" />;
    }
    if (status === "connecting") {
      return <PhoneCall className="h-6 w-6 text-[#0D9488]" aria-hidden="true" />;
    }
    return (
      <Mic
        className={`h-7 w-7 ${
          status === "listening" || status === "ai_speaking"
            ? "text-[#0D9488]"
            : "text-[#0F766E]"
        }`}
        aria-hidden="true"
      />
    );
  };

  return (
    <div className="relative flex h-[220px] w-[220px] items-center justify-center select-none">
      <canvas
        ref={canvasRef}
        className="h-[220px] w-[220px]"
        aria-label="Live voice waveform visualizer"
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-50/90 border border-teal-100">
          {renderCenterIcon()}
        </div>
      </div>
    </div>
  );
}
