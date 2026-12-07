import "dotenv/config";
import http from "http";
import path from "path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from "@google/genai";
import {
  appointmentStore,
  CLINIC_TIME_SLOTS,
  getTodayDateString,
  getTomorrowDateString,
} from "./server/appointments.ts";

// Dedicated module-scope Live API client configured with v1beta
let cachedLiveAi: GoogleGenAI | null = null;
function getLiveAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!cachedLiveAi) {
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedLiveAi;
}

const checkAvailabilityDecl: FunctionDeclaration = {
  name: "check_availability",
  description:
    "Checks open appointment time slots for City General Dental Care on a given date, excluding already booked slots.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      date: {
        type: Type.STRING,
        description: "The requested date in YYYY-MM-DD format.",
      },
    },
    required: ["date"],
  },
};

const bookAppointmentDecl: FunctionDeclaration = {
  name: "book_appointment",
  description:
    "Validates that the requested time slot is free and books an appointment for a patient, returning a confirmation ID.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      patientName: {
        type: Type.STRING,
        description: "Full name of the patient.",
      },
      date: {
        type: Type.STRING,
        description: "Appointment date in YYYY-MM-DD format.",
      },
      timeSlot: {
        type: Type.STRING,
        description:
          "Preferred time slot (e.g., 10:00 AM, 11:30 AM, 2:00 PM, 4:30 PM).",
      },
      reason: {
        type: Type.STRING,
        description:
          "Reason for the dental or wellness appointment (e.g., Dental Cleaning, Crown Consultation, Teeth Whitening).",
      },
    },
    required: ["patientName", "date", "timeSlot", "reason"],
  },
};

const cancelAppointmentDecl: FunctionDeclaration = {
  name: "cancel_appointment",
  description:
    "Finds and cancels a confirmed appointment matching the patient name and date, freeing up the time slot.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      patientName: {
        type: Type.STRING,
        description: "Full name of the patient whose appointment is being cancelled.",
      },
      date: {
        type: Type.STRING,
        description: "Appointment date in YYYY-MM-DD format.",
      },
    },
    required: ["patientName", "date"],
  },
};

function buildSystemInstruction(): string {
  const today = getTodayDateString();
  const tomorrow = getTomorrowDateString();
  const readableToday = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return [
    "You are Mahek, the front-desk receptionist for City General Dental Care.",
    `Today's date is ${readableToday} (${today}). Tomorrow's date is ${tomorrow}.`,
    "Clinic hours are 9:00 AM to 5:00 PM, with standard slots at 9:00 AM, 10:00 AM, 11:30 AM, 1:00 PM, 2:00 PM, 3:30 PM, and 4:30 PM.",
    "Services: dental cleanings, exams, root canals, crowns, teeth whitening, and emergency dental care.",
    "Strict communication rules:",
    "1. Introduce yourself briefly on call start: 'City General Dental Care, Mahek speaking. How can I help you?'",
    "2. Keep every reply strictly concise, direct, and limited to 1 to 2 short sentences with zero unnecessary chatter, filler, or markdown.",
    "3. Always call check_availability(date) before stating open slots.",
    "4. Before calling book_appointment, make sure you have the patient's full name, date, time slot, and visit reason.",
    "5. After booking, state only the confirmation ID, date, and time slot in one crisp sentence.",
    "6. When cancelling, confirm patient name and date, call cancel_appointment(patientName, date), and confirm the freed slot concisely.",
    "7. If a slot is booked, state that briefly and offer the open slots returned by the tool.",
  ].join("\n");
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const scheduleClients = new Set<WebSocket>();

  function broadcastScheduleUpdate() {
    const payload = {
      type: "appointments",
      appointments: appointmentStore.getAll(),
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    };
    for (const client of scheduleClients) {
      sendJson(client, payload);
    }
  }

  // REST API routes
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get("/api/appointments", (_req, res) => {
    res.json({
      appointments: appointmentStore.getAll(),
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    });
  });

  app.post("/api/appointments/reset", (_req, res) => {
    const appointments = appointmentStore.resetDemoData();
    broadcastScheduleUpdate();
    res.json({
      appointments,
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    });
  });

  app.patch("/api/appointments/:id/status", (req, res) => {
    const { id } = req.params;
    const status = req.body?.status;
    if (status !== "Completed" && status !== "Cancelled") {
      res.status(400).json({ error: "Status must be Completed or Cancelled." });
      return;
    }

    const result = appointmentStore.updateAppointmentStatus(id, status);
    if (!result.success) {
      res.status(result.code === "LOCKED" ? 409 : 404).json({ error: result.error });
      return;
    }

    broadcastScheduleUpdate();
    res.json({
      appointment: result.appointment,
      appointments: appointmentStore.getAll(),
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    });
  });

  app.patch("/api/appointments/:id/reschedule", (req, res) => {
    const { id } = req.params;
    const date = typeof req.body?.date === "string" ? req.body.date : "";
    const timeSlot = typeof req.body?.timeSlot === "string" ? req.body.timeSlot : "";

    const result = appointmentStore.rescheduleAppointment(id, date, timeSlot);
    if (!result.success) {
      res.status(409).json({
        error: result.error,
        availableSlots: result.availableSlots,
      });
      return;
    }

    broadcastScheduleUpdate();
    res.json({
      appointment: result.appointment,
      appointments: appointmentStore.getAll(),
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    });
  });

  // Mount Vite middleware in development or serve built static files in production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = http.createServer(app);
  const scheduleWss = new WebSocketServer({ noServer: true });
  const liveWss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (url.pathname === "/ws/schedule") {
      scheduleWss.handleUpgrade(request, socket, head, (ws) => {
        scheduleWss.emit("connection", ws, request);
      });
    } else if (url.pathname === "/ws/live") {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  // Real-time schedule synchronization channel
  scheduleWss.on("connection", (ws) => {
    scheduleClients.add(ws);
    sendJson(ws, {
      type: "appointments",
      appointments: appointmentStore.getAll(),
      today: getTodayDateString(),
      slots: CLINIC_TIME_SLOTS,
    });

    ws.on("close", () => {
      scheduleClients.delete(ws);
    });
  });

  // Bidirectional Gemini Live API proxy channel
  liveWss.on("connection", (clientWs) => {
    const liveAi = getLiveAiClient();
    if (!liveAi) {
      sendJson(clientWs, {
        type: "error",
        code: "MISSING_API_KEY",
        message:
          "Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.",
      });
      clientWs.close(1008, "Missing GEMINI_API_KEY");
      return;
    }

    let isClientClosed = false;
    let sessionRef: Session | null = null;

    const sessionPromise = liveAi.live.connect({
      model: "gemini-4-live",
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Zephyr" },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: buildSystemInstruction(),
        tools: [
          {
            functionDeclarations: [
              checkAvailabilityDecl,
              bookAppointmentDecl,
              cancelAppointmentDecl,
            ],
          },
        ],
      },
      callbacks: {
        onopen: () => {
          if (isClientClosed) return;
          sendJson(clientWs, { type: "session_ready" });
          sessionPromise
            .then((session) => {
              sessionRef = session;
              if (!isClientClosed) {
                session.sendRealtimeInput({
                  text: "A patient just connected. Say exactly: 'City General Dental Care, Mahek speaking. How can I help you?'",
                });
              }
            })
            .catch(() => {
              // Handled in main catch below
            });
        },
        onmessage: (message: LiveServerMessage) => {
          if (isClientClosed) return;

          const content = message.serverContent;

          // Barge-in / interruption handling
          if (content?.interrupted) {
            sendJson(clientWs, { type: "interrupted" });
          }

          // Streamed 24kHz PCM audio output
          if (content?.modelTurn?.parts) {
            for (const part of content.modelTurn.parts) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }
          }

          // Live user and model transcriptions
          if (content?.inputTranscription?.text) {
            sendJson(clientWs, {
              type: "input_transcript",
              text: content.inputTranscription.text,
            });
          }

          if (content?.outputTranscription?.text) {
            sendJson(clientWs, {
              type: "output_transcript",
              text: content.outputTranscription.text,
            });
          }

          if (content?.turnComplete) {
            sendJson(clientWs, { type: "turn_complete" });
          }

          // Real-time Function Calling (Tools)
          const functionCalls = message.toolCall?.functionCalls;
          if (functionCalls && functionCalls.length > 0) {
            const functionResponses: Array<{
              id?: string;
              name?: string;
              response: Record<string, unknown>;
            }> = [];

            for (const call of functionCalls) {
              const name = call.name ?? "";
              const args = (call.args ?? {}) as Record<string, unknown>;

              sendJson(clientWs, {
                type: "tool_call",
                id: call.id,
                name,
                args,
              });

              let result: Record<string, unknown>;
              try {
                if (name === "check_availability") {
                  result = appointmentStore.checkAvailability(String(args.date ?? ""));
                } else if (name === "book_appointment") {
                  result = appointmentStore.bookAppointment({
                    patientName: String(args.patientName ?? ""),
                    date: String(args.date ?? ""),
                    timeSlot: String(args.timeSlot ?? ""),
                    reason: String(args.reason ?? ""),
                  });
                  if (result.success) {
                    broadcastScheduleUpdate();
                  }
                } else if (name === "cancel_appointment") {
                  result = appointmentStore.cancelAppointment({
                    patientName: String(args.patientName ?? ""),
                    date: String(args.date ?? ""),
                  });
                  if (result.success) {
                    broadcastScheduleUpdate();
                  }
                } else {
                  result = {
                    success: false,
                    error: `Unknown tool "${name}".`,
                  };
                }
              } catch (err) {
                result = {
                  success: false,
                  error: err instanceof Error ? err.message : "Tool execution failed.",
                };
              }

              sendJson(clientWs, {
                type: "tool_result",
                id: call.id,
                name,
                result,
              });

              functionResponses.push({
                id: call.id,
                name: call.name,
                response: result,
              });
            }

            sessionPromise
              .then((session) => {
                if (!isClientClosed) {
                  session.sendToolResponse({ functionResponses });
                }
              })
              .catch((err) => {
                sendJson(clientWs, {
                  type: "error",
                  message:
                    err instanceof Error
                      ? err.message
                      : "Failed to return tool result to Gemini Live.",
                });
              });
          }
        },
        onerror: (err) => {
          if (isClientClosed) return;
          sendJson(clientWs, {
            type: "error",
            message:
              err instanceof Error
                ? err.message
                : "Gemini Live connection encountered an error.",
          });
        },
        onclose: (event) => {
          if (isClientClosed) return;
          sendJson(clientWs, {
            type: "session_closed",
            reason: event?.reason || "Voice session ended.",
          });
        },
      },
    });

    sessionPromise
      .then((session) => {
        sessionRef = session;
        if (isClientClosed) {
          session.close();
        }
      })
      .catch((err) => {
        if (!isClientClosed) {
          sendJson(clientWs, {
            type: "error",
            message:
              err instanceof Error
                ? err.message
                : "Could not establish Gemini Live voice session.",
          });
          clientWs.close(1011, "Gemini Live connection failed");
        }
      });

    clientWs.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          data?: string;
        };
        if (msg.type === "audio" && typeof msg.data === "string" && msg.data.length > 0) {
          sessionPromise
            .then((session) => {
              if (!isClientClosed) {
                session.sendRealtimeInput({
                  audio: {
                    data: msg.data as string,
                    mimeType: "audio/pcm;rate=16000",
                  },
                });
              }
            })
            .catch(() => {
              // Connection error handled elsewhere
            });
        } else if (msg.type === "end_call") {
          isClientClosed = true;
          sessionRef?.close();
          clientWs.close(1000, "Call ended by user");
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on("close", () => {
      isClientClosed = true;
      try {
        sessionRef?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`City General Dental Care server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
