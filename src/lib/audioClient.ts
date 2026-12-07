export type MicErrorCode =
  | "permission_denied"
  | "not_found"
  | "not_readable"
  | "unsupported"
  | "unknown";

export class MicrophoneAccessError extends Error {
  public readonly code: MicErrorCode;

  constructor(code: MicErrorCode, message: string) {
    super(message);
    this.name = "MicrophoneAccessError";
    this.code = code;
  }
}

const TARGET_INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

function downsampleFloat32(
  buffer: Float32Array,
  inputRate: number,
  targetRate: number
): Float32Array {
  if (inputRate === targetRate) {
    return buffer;
  }
  const ratio = inputRate / targetRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768;
  }
  return float32;
}

export interface AudioLevels {
  inputLevel: number;
  outputLevel: number;
  isAiPlaying: boolean;
  spectrum: number[];
}

export class VoiceAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private muted = false;
  private disposed = false;

  private inputFreqData = new Uint8Array(32);
  private outputFreqData = new Uint8Array(32);

  public async startCapture(
    onAudioChunk: (base64Pcm16: string) => void
  ): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new MicrophoneAccessError(
        "unsupported",
        "Your browser does not support microphone capture."
      );
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: TARGET_INPUT_SAMPLE_RATE,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        throw new MicrophoneAccessError(
          "permission_denied",
          "Microphone access was blocked. Allow microphone permissions for this site and try again."
        );
      }
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        throw new MicrophoneAccessError(
          "not_found",
          "No microphone device was detected. Connect a microphone and try again."
        );
      }
      if (name === "NotReadableError" || name === "TrackStartError") {
        throw new MicrophoneAccessError(
          "not_readable",
          "Your microphone is currently in use by another application."
        );
      }
      throw new MicrophoneAccessError(
        "unknown",
        err instanceof Error
          ? err.message
          : "Unable to access your microphone."
      );
    }

    if (this.disposed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    this.mediaStream = stream;

    const inputCtx = new AudioContext({ sampleRate: TARGET_INPUT_SAMPLE_RATE });
    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }
    this.inputCtx = inputCtx;

    const outputCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
    if (outputCtx.state === "suspended") {
      await outputCtx.resume();
    }
    this.outputCtx = outputCtx;
    this.nextStartTime = outputCtx.currentTime;

    const outputAnalyser = outputCtx.createAnalyser();
    outputAnalyser.fftSize = 64;
    outputAnalyser.smoothingTimeConstant = 0.72;
    outputAnalyser.connect(outputCtx.destination);
    this.outputAnalyser = outputAnalyser;

    const source = inputCtx.createMediaStreamSource(stream);
    this.sourceNode = source;

    const inputAnalyser = inputCtx.createAnalyser();
    inputAnalyser.fftSize = 64;
    inputAnalyser.smoothingTimeConstant = 0.75;
    this.inputAnalyser = inputAnalyser;

    // Zero-gain node prevents mic loopback feedback while keeping ScriptProcessor active
    const muteGain = inputCtx.createGain();
    muteGain.gain.value = 0;
    this.muteGainNode = muteGain;

    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    this.processorNode = processor;

    source.connect(inputAnalyser);
    inputAnalyser.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(inputCtx.destination);

    processor.onaudioprocess = (event) => {
      if (this.disposed || this.muted) {
        return;
      }
      const rawSamples = event.inputBuffer.getChannelData(0);
      const resampled = downsampleFloat32(
        rawSamples,
        inputCtx.sampleRate,
        TARGET_INPUT_SAMPLE_RATE
      );
      const base64 = float32ToPcm16Base64(resampled);
      onAudioChunk(base64);
    };
  }

  public playPcmChunk(
    base64Data: string,
    onAllEnded?: () => void
  ): void {
    const outputCtx = this.outputCtx;
    const outputAnalyser = this.outputAnalyser;
    if (!outputCtx || !outputAnalyser || this.disposed) {
      return;
    }

    if (outputCtx.state === "suspended") {
      void outputCtx.resume();
    }

    const float32 = base64Pcm16ToFloat32(base64Data);
    if (float32.length === 0) return;

    const buffer = outputCtx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(float32);

    const source = outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outputAnalyser);

    const now = outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.01;
    }

    const startAt = this.nextStartTime;
    this.nextStartTime = startAt + buffer.duration;
    this.activeSources.add(source);

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && onAllEnded) {
        onAllEnded();
      }
    };

    source.start(startAt);
  }

  public stopPlaybackImmediately(): void {
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Source may have already finished
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.mediaStream) {
      for (const track of this.mediaStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
  }

  public getLevels(): AudioLevels {
    let inputLevel = 0;
    let outputLevel = 0;
    const spectrum = new Array<number>(24).fill(0);

    if (this.inputAnalyser && !this.muted) {
      this.inputAnalyser.getByteFrequencyData(this.inputFreqData);
      let sum = 0;
      for (let i = 0; i < this.inputFreqData.length; i++) {
        sum += this.inputFreqData[i];
      }
      inputLevel = Math.min(1, sum / (this.inputFreqData.length * 140));
    }

    const isAiPlaying = this.activeSources.size > 0;
    if (this.outputAnalyser && isAiPlaying) {
      this.outputAnalyser.getByteFrequencyData(this.outputFreqData);
      let sum = 0;
      for (let i = 0; i < this.outputFreqData.length; i++) {
        sum += this.outputFreqData[i];
      }
      outputLevel = Math.min(1, sum / (this.outputFreqData.length * 140));
    }

    const activeData = isAiPlaying ? this.outputFreqData : this.inputFreqData;
    const activeMuted = !isAiPlaying && this.muted;
    for (let i = 0; i < spectrum.length; i++) {
      if (activeMuted) {
        spectrum[i] = 0;
      } else {
        const idx = Math.min(activeData.length - 1, Math.floor((i / spectrum.length) * activeData.length));
        spectrum[i] = activeData[idx] / 255;
      }
    }

    return {
      inputLevel,
      outputLevel,
      isAiPlaying,
      spectrum,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.stopPlaybackImmediately();

    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.muteGainNode?.disconnect();
      this.inputAnalyser?.disconnect();
      this.outputAnalyser?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
    }

    void this.inputCtx?.close();
    void this.outputCtx?.close();

    this.processorNode = null;
    this.sourceNode = null;
    this.muteGainNode = null;
    this.inputAnalyser = null;
    this.outputAnalyser = null;
    this.mediaStream = null;
    this.inputCtx = null;
    this.outputCtx = null;
  }
}
