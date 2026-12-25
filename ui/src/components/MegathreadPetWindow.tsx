import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { LogicalSize, PhysicalPosition } from "@tauri-apps/api/dpi";
import { listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { AudioLines, LoaderCircle, MessageSquareText, Mic, MonitorUp, Send, X } from "@/components/ui/icons";
import type { SttWorkerHost, TranscriptEventListener } from "@moonshine-ai/moonshine-wasm";
import { api, type McpApprovalRequest, streamMegathread, type StreamEvent } from "../api";
import AgentAvatar from "./AgentAvatar";
import { DEFAULT_AGENT_AVATAR_STYLE, DEFAULT_AGENT_FACE_COLOR } from "./agentAvatars";
import { useScreenSession } from "../hooks/useScreenSession";

const MEGATHREAD_AGENT_ID = "crewbot-megathread";
const STOP_VOICE_PHRASE = /\bstop[\s,]+mega[\s,]*thread\b/i;
const VOICE_CONSENT_STORAGE_KEY = "crewbot.megathread.microphone-consent.v1";

function hasSavedVoiceConsent() {
  try {
    return localStorage.getItem(VOICE_CONSENT_STORAGE_KEY) === "accepted";
  } catch {
    return false;
  }
}

function saveVoiceConsent() {
  try {
    localStorage.setItem(VOICE_CONSENT_STORAGE_KEY, "accepted");
    return true;
  } catch {
    return false;
  }
}

type VoiceEngine = {
  host: SttWorkerHost;
  streamId: string;
  streamCreated: boolean;
  streamStarted: boolean;
  mediaStream?: MediaStream;
  audioContext?: AudioContext;
  sourceNode?: MediaStreamAudioSourceNode;
  captureNode?: AudioWorkletNode;
  scriptNode?: ScriptProcessorNode;
  muteNode?: GainNode;
};

const VOICE_CAPTURE_WORKLET = `
class CrewBotVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.nextSample = 0;
    this.inputIndex = 0;
    this.previous = 0;
    this.hasPrevious = false;
    this.output = new Float32Array(4096);
    this.outputLength = 0;
    this.port.onmessage = (event) => {
      if (event.data === "flush") this.flush();
    };
  }
  push(sample) {
    this.output[this.outputLength++] = sample;
    if (this.outputLength === this.output.length) this.flush();
  }
  flush() {
    if (!this.outputLength) return;
    const chunk = this.output.slice(0, this.outputLength);
    this.port.postMessage(chunk, [chunk.buffer]);
    this.output = new Float32Array(4096);
    this.outputLength = 0;
  }
  process(inputs, outputs) {
    const channels = inputs[0];
    for (const channel of outputs[0] || []) channel.fill(0);
    if (!channels || !channels.length) return true;
    const length = channels[0].length;
    for (let frame = 0; frame < length; frame++) {
      let sample = 0;
      for (const channel of channels) sample += channel[frame] || 0;
      sample /= channels.length;
      if (!this.hasPrevious) {
        this.previous = sample;
        this.hasPrevious = true;
        this.push(sample);
        this.nextSample = this.ratio;
        this.inputIndex = 1;
        continue;
      }
      while (this.nextSample <= this.inputIndex) {
        const position = this.nextSample - (this.inputIndex - 1);
        this.push(this.previous + (sample - this.previous) * position);
        this.nextSample += this.ratio;
      }
      this.previous = sample;
      this.inputIndex++;
    }
    return true;
  }
}
registerProcessor("crewbot-voice-capture", CrewBotVoiceCapture);
`;

function makeFallbackResampler(inputRate: number) {
  const ratio = inputRate / 16000;
  let nextSample = 0;
  let inputIndex = 0;
  let previous = 0;
  let hasPrevious = false;
  return (input: Float32Array) => {
    const output = new Float32Array(Math.ceil(input.length / ratio) + 1);
    let outputLength = 0;
    for (const sample of input) {
      if (!hasPrevious) {
        previous = sample;
        hasPrevious = true;
        output[outputLength++] = sample;
        nextSample = ratio;
        inputIndex = 1;
        continue;
      }
      while (nextSample <= inputIndex) {
        const position = nextSample - (inputIndex - 1);
        output[outputLength++] = previous + (sample - previous) * position;
        nextSample += ratio;
      }
      previous = sample;
      inputIndex++;
    }
    return output.slice(0, outputLength);
  };
}

async function disposeVoiceEngine(engine: VoiceEngine) {
  if (engine.captureNode) {
    engine.captureNode.port.postMessage("flush");
    await new Promise((resolve) => window.setTimeout(resolve, 32));
  }
  if (engine.scriptNode) engine.scriptNode.onaudioprocess = null;
  engine.captureNode?.disconnect();
  engine.scriptNode?.disconnect();
  engine.sourceNode?.disconnect();
  engine.muteNode?.disconnect();
  engine.mediaStream?.getTracks().forEach((track) => track.stop());
  await engine.audioContext?.close().catch(() => {});
  if (engine.streamStarted) await engine.host.stop(engine.streamId).catch(() => {});
  if (engine.streamCreated) await engine.host.closeStream(engine.streamId).catch(() => {});
  engine.host.close();
}

function messageFromEvent(event: StreamEvent): string {
  const message = typeof event.message === "string" ? event.message : "";
  return message.trim();
}

export default function MegathreadPetWindow() {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const conversationIdRef = useRef<string | null>(null);
  const [appearance, setAppearance] = useState<{ color: string; avatar_style: string }>({
    color: DEFAULT_AGENT_FACE_COLOR,
    avatar_style: DEFAULT_AGENT_AVATAR_STYLE,
  });
  const [visibleReply, setVisibleReply] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [desktopControlRequested, setDesktopControlRequested] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceConsentOpen, setVoiceConsentOpen] = useState(false);
  const [voiceConsentAccepted, setVoiceConsentAccepted] = useState(hasSavedVoiceConsent);
  const voiceModeRef = useRef(false);
  const voiceGenerationRef = useRef(0);
  const voiceEngineRef = useRef<VoiceEngine | null>(null);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [voiceProgress, setVoiceProgress] = useState<number | null>(null);
  const [queuedVoiceCount, setQueuedVoiceCount] = useState(0);
  const [pendingVoiceText, setPendingVoiceText] = useState("");
  const voiceWaveRef = useRef<HTMLSpanElement>(null);
  const voiceQueueRef = useRef<string[]>([]);
  const voicePendingRef = useRef("");
  const voiceFlushTimerRef = useRef<number | null>(null);
  const lastVoiceProgressRef = useRef(-1);
  const sendTextRef = useRef<(content: string, fromVoice?: boolean) => Promise<void>>(async () => {});
  const processVoiceLineRef = useRef<(line: string) => void>(() => {});
  const screenSession = useScreenSession({ conversationId, agentIds: [MEGATHREAD_AGENT_ID] });
  const screenSessionRef = useRef(screenSession);
  screenSessionRef.current = screenSession;
  conversationIdRef.current = conversationId;
  const [megathreadSupportsImages, setMegathreadSupportsImages] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [approval, setApproval] = useState<McpApprovalRequest | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalHint, setApprovalHint] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const consentAllowRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!voiceConsentOpen) return;
    const frame = window.requestAnimationFrame(() => consentAllowRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVoiceConsentOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [voiceConsentOpen]);

  useEffect(() => {
    if (!composerOpen) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [composerOpen]);

  useEffect(() => {
    let disposed = false;
    void api.megathreadHistory().then((history) => {
      if (disposed) return;
      conversationIdRef.current = history.conversation_id;
      setConversationId(history.conversation_id);
    }).catch((reason: unknown) => {
      if (!disposed) setError(reason instanceof Error ? reason.message : "Could not load CrewBot Assistant.");
    });
    return () => {
      disposed = true;
      abortRef.current?.abort();
      voiceModeRef.current = false;
      voiceGenerationRef.current += 1;
      const engine = voiceEngineRef.current;
      voiceEngineRef.current = null;
      if (engine) void disposeVoiceEngine(engine);
      if (voiceFlushTimerRef.current !== null) window.clearTimeout(voiceFlushTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
    let disposed = false;
    const refreshPendingApproval = async () => {
      try {
        const { requests } = await api.pendingMcpApprovals();
        if (disposed) return;
        const request = requests.find((item) => item.agent_id === MEGATHREAD_AGENT_ID);
        if (request) setApproval(request);
      } catch {
        // The live stream remains the primary path; polling recovers a missed approval event.
      }
    };
    void refreshPendingApproval();
    const interval = window.setInterval(() => void refreshPendingApproval(), 1000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [busy]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let unlistenDesktopControl: (() => void) | undefined;
    void api.ensureMegathreadAgent().then(({ agent }) => {
      if (!disposed) {
        setAppearance({ color: agent.color, avatar_style: agent.avatar_style });
        setMegathreadSupportsImages(agent.supports_images === true);
        setDesktopControlRequested(agent.megathread_desktop_control_enabled !== false);
      }
    }).catch(() => {});
    void listen<{ color: string; avatar_style: string }>("crewbot-megathread-appearance", (event) => {
      setAppearance(event.payload);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(() => {});
    void listen<{ enabled: boolean }>("crewbot-megathread-desktop-control", (event) => {
      setDesktopControlRequested(event.payload.enabled);
    }).then((stop) => {
      if (disposed) stop();
      else unlistenDesktopControl = stop;
    }).catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
      unlistenDesktopControl?.();
    };
  }, []);

  useEffect(() => {
    const stopDragging = () => setDragging(false);
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("pointercancel", stopDragging);
    window.addEventListener("blur", stopDragging);
    return () => {
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
      window.removeEventListener("blur", stopDragging);
    };
  }, []);

  const responseText = error || visibleReply;
  const responsePanelVisible = Boolean(responseText);

  const captureBounds = screenSession.session?.capture_bounds;
  const captureBoundsKey = captureBounds
    ? `${captureBounds.x},${captureBounds.y},${captureBounds.width},${captureBounds.height}`
    : "current-monitor";

  useEffect(() => {
    let cancelled = false;
    const placeIsland = async () => {
      const appWindow = getCurrentWindow();
      const monitor = await currentMonitor().catch(() => null);
      if (cancelled) return;
      const scale = await appWindow.scaleFactor().catch(() => 1);
      const [captureX, captureY, captureWidth, captureHeight] = captureBoundsKey.split(",");
      const bounds = captureBoundsKey !== "current-monitor"
        ? { x: Number(captureX), y: Number(captureY), width: Number(captureWidth), height: Number(captureHeight) }
        : monitor
          ? { x: monitor.position.x, y: monitor.position.y, width: monitor.size.width, height: monitor.size.height }
          : null;
      const logicalWidth = Math.max(520, Math.min(720, bounds ? bounds.width / scale - 28 : 720));
      const responseLines = Math.min(7, Math.max(1, Math.ceil(responseText.length / Math.max(48, Math.floor(logicalWidth * 0.15)))));
      const responseHeight = responsePanelVisible ? 24 + responseLines * 19 : 0;
      const logicalHeight = (voiceConsentOpen ? 218 : 108) + (approval ? 270 : 0) + (composerOpen ? 61 : 0) + (responsePanelVisible ? responseHeight + 7 : 0);
      await appWindow.setSize(new LogicalSize(logicalWidth, logicalHeight)).catch(() => {});
      if (cancelled || !bounds) return;
      const islandWidth = logicalWidth * scale;
      const margin = 14 * scale;
      const x = Math.round(bounds.x + Math.max(margin, (bounds.width - islandWidth) / 2));
      const y = Math.round(bounds.y + 12 * scale);
      await appWindow.setPosition(new PhysicalPosition(x, y)).catch(() => {});
    };
    void placeIsland();
    return () => { cancelled = true; };
  }, [captureBoundsKey, voiceConsentOpen, approval?.approval_id, composerOpen, responsePanelVisible, responseText]);

  const startPetDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    setDragging(true);
    void getCurrentWindow().startDragging().catch(() => setDragging(false));
  };

  const hide = () => {
    // Close the native window synchronously from the user's point of view;
    // portal shutdown can take several seconds on some desktops.
    void getCurrentWindow().hide().catch(() => {});
    void invoke("set_megathread_pet_visible", { visible: false }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Could not close CrewBot Assistant.");
    });
    void screenSession.stop();
  };

  const stopVoiceMode = useCallback(() => {
    voiceGenerationRef.current += 1;
    voiceModeRef.current = false;
    setVoiceMode(false);
    voicePendingRef.current = "";
    setPendingVoiceText("");
    setVoiceStatus("");
    setVoiceProgress(null);
    if (voiceFlushTimerRef.current !== null) {
      window.clearTimeout(voiceFlushTimerRef.current);
      voiceFlushTimerRef.current = null;
    }
    const engine = voiceEngineRef.current;
    voiceEngineRef.current = null;
    if (engine) void disposeVoiceEngine(engine);
  }, []);

  const queueVoicePhrase = useCallback((phrase: string) => {
    const content = phrase.trim();
    if (!content) return;
    if (busyRef.current || voiceQueueRef.current.length > 0) {
      voiceQueueRef.current.push(content);
      setQueuedVoiceCount(voiceQueueRef.current.length);
      return;
    }
    void sendTextRef.current(content, true);
  }, []);

  const processVoiceLine = useCallback((line: string) => {
    if (!voiceModeRef.current) return;
    const content = line.trim();
    if (!content) return;
    const pending = [voicePendingRef.current, content].filter(Boolean).join(" ").trim();
    voicePendingRef.current = pending;
    setPendingVoiceText(pending);
    const stopMatch = STOP_VOICE_PHRASE.exec(pending);
    if (stopMatch) {
      if (voiceFlushTimerRef.current !== null) {
        window.clearTimeout(voiceFlushTimerRef.current);
        voiceFlushTimerRef.current = null;
      }
      const beforeStopPhrase = pending.slice(0, stopMatch.index).trim();
      voicePendingRef.current = "";
      setPendingVoiceText("");
      if (beforeStopPhrase) queueVoicePhrase(beforeStopPhrase);
      stopVoiceMode();
      return;
    }

    if (voiceFlushTimerRef.current !== null) window.clearTimeout(voiceFlushTimerRef.current);
    const waitingForStopPhrase = /\bstop[\s,]*(?:mega[\s,]*)?$/i.test(pending);
    voiceFlushTimerRef.current = window.setTimeout(() => {
      voiceFlushTimerRef.current = null;
      const phrase = voicePendingRef.current.trim();
      voicePendingRef.current = "";
      setPendingVoiceText("");
      if (voiceModeRef.current) queueVoicePhrase(phrase);
    }, waitingForStopPhrase ? 2500 : 1100);
  }, [queueVoicePhrase, stopVoiceMode]);
  processVoiceLineRef.current = processVoiceLine;

  const startVoiceMode = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This webview cannot access a microphone. You can keep typing here.");
      return;
    }
    setError("");
    setNotice("");
    voicePendingRef.current = "";
    setPendingVoiceText("");
    setVoiceStatus("Loading the local English speech model");
    setVoiceProgress(null);
    lastVoiceProgressRef.current = -1;
    const generation = ++voiceGenerationRef.current;
    const isCurrent = () => voiceModeRef.current && voiceGenerationRef.current === generation;
    voiceModeRef.current = true;
    setVoiceMode(true);
    let engine: VoiceEngine | null = null;
    let startupStage = "checking local speech support";
    try {
      if (!window.crossOriginIsolated) {
        throw new Error("This webview has not enabled the isolation required for local speech recognition. The CrewBot Assistant page needs its COOP/COEP headers, and Linux WebKitGTK needs SharedArrayBuffer enabled. Fully quit and reopen CrewBot after updating.");
      }
      const { ModelArch, SttWorkerHost, sttWorkerSupported } = await import("@moonshine-ai/moonshine-wasm");
      if (!sttWorkerSupported()) throw new Error("This webview does not support local voice processing.");

      const host = new SttWorkerHost();
      const streamId = `crewbot-megathread-${generation}`;
      engine = { host, streamId, streamCreated: false, streamStarted: false };
      voiceEngineRef.current = engine;
      host.onProgress = (_id, loaded, total) => {
        if (!isCurrent()) return;
        const progress = total ? Math.min(100, Math.floor((loaded / total) * 100)) : null;
        if (progress !== lastVoiceProgressRef.current) {
          lastVoiceProgressRef.current = progress ?? -1;
          setVoiceProgress(progress);
          setVoiceStatus(progress === null ? "Downloading the local speech model" : `Downloading local speech model · ${progress}%`);
        }
      };
      startupStage = "loading the English speech model";
      await host.loadTranscriber({
        transcriberId: streamId,
        modelArch: ModelArch.MediumStreaming,
        source: { kind: "catalog", language: "en" },
      });
      lastVoiceProgressRef.current = 100;
      setVoiceProgress(null);
      setVoiceStatus("Preparing local recognition");
      if (!isCurrent()) {
        if (voiceEngineRef.current === engine) voiceEngineRef.current = null;
        await disposeVoiceEngine(engine);
        return;
      }

      startupStage = "preparing the transcription stream";
      await host.createStream(streamId, streamId, { updateInterval: 0.5, priority: 0 });
      engine.streamCreated = true;
      const transcriptListener: TranscriptEventListener = {
        onLineTextChanged: ({ line }) => {
          if (!isCurrent()) return;
          const live = line.text.trim();
          const pending = voicePendingRef.current;
          setPendingVoiceText(pending && !live.startsWith(pending) ? `${pending} ${live}` : live || pending);
        },
        onLineCompleted: ({ line }) => {
          if (isCurrent()) processVoiceLineRef.current(line.text);
        },
        onError: ({ error: transcriptError }) => {
          if (!isCurrent()) return;
          stopVoiceMode();
          setError(`Local voice recognition stopped: ${transcriptError.message}`);
        },
      };
      host.setListener(streamId, transcriptListener);
      startupStage = "starting the local speech engine";
      await host.start(streamId);
      engine.streamStarted = true;
      if (!isCurrent()) {
        if (voiceEngineRef.current === engine) voiceEngineRef.current = null;
        await disposeVoiceEngine(engine);
        return;
      }

      setVoiceStatus("Waiting for microphone permission");
      startupStage = "opening the microphone";
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: { ideal: 1 }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!isCurrent()) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      engine.mediaStream = mediaStream;
      startupStage = "initializing audio capture";
      const audioContext = new AudioContext({ latencyHint: "interactive" });
      engine.audioContext = audioContext;
      if (audioContext.state === "suspended") await audioContext.resume();
      if (!isCurrent()) return;
      const sourceNode = audioContext.createMediaStreamSource(mediaStream);
      const muteNode = audioContext.createGain();
      muteNode.gain.value = 0;
      engine.sourceNode = sourceNode;
      engine.muteNode = muteNode;

      if (audioContext.audioWorklet) {
        startupStage = "starting the audio capture worker";
        const workletUrl = URL.createObjectURL(new Blob([VOICE_CAPTURE_WORKLET], { type: "application/javascript" }));
        try {
          await audioContext.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }
        if (!isCurrent()) return;
        const captureNode = new AudioWorkletNode(audioContext, "crewbot-voice-capture", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        engine.captureNode = captureNode;
        captureNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
          if (isCurrent() && event.data.length) {
            let energy = 0;
            for (let index = 0; index < event.data.length; index += 1) energy += event.data[index] * event.data[index];
            const level = Math.min(1, Math.sqrt(energy / event.data.length) * 5.5);
            voiceWaveRef.current?.querySelectorAll("i").forEach((bar, index) => {
              const envelope = 0.35 + 0.65 * Math.abs(Math.sin((index + 1) * 1.47));
              (bar as HTMLElement).style.height = `${3 + level * 21 * envelope}px`;
            });
            host.addAudio(streamId, event.data, 16000);
          }
        };
        sourceNode.connect(captureNode);
        captureNode.connect(muteNode);
      } else {
        startupStage = "starting audio capture";
        const resample = makeFallbackResampler(audioContext.sampleRate);
        const scriptNode = audioContext.createScriptProcessor(4096, 1, 1);
        engine.scriptNode = scriptNode;
        scriptNode.onaudioprocess = (event) => {
          if (!isCurrent()) return;
          const input = event.inputBuffer.getChannelData(0);
          let energy = 0;
          for (let index = 0; index < input.length; index += 1) energy += input[index] * input[index];
          const level = Math.min(1, Math.sqrt(energy / input.length) * 5.5);
          voiceWaveRef.current?.querySelectorAll("i").forEach((bar, index) => {
            const envelope = 0.35 + 0.65 * Math.abs(Math.sin((index + 1) * 1.47));
            (bar as HTMLElement).style.height = `${3 + level * 21 * envelope}px`;
          });
          const audio = resample(input);
          if (audio.length) host.addAudio(streamId, audio, 16000);
        };
        sourceNode.connect(scriptNode);
        scriptNode.connect(muteNode);
      }
      muteNode.connect(audioContext.destination);
      setVoiceStatus("Listening on this device");
    } catch (reason) {
      if (engine && voiceEngineRef.current === engine) {
        voiceEngineRef.current = null;
        await disposeVoiceEngine(engine);
      }
      if (!isCurrent()) return;
      stopVoiceMode();
      const cause = reason instanceof Error
        ? `${reason.name}${"code" in reason && typeof reason.code === "number" ? ` (code ${reason.code})` : ""}: ${reason.message}`
        : typeof reason === "string" ? reason : "Could not start local voice recognition.";
      const message = `Local voice recognition could not start while ${startupStage}: ${cause}`;
      setError(message.includes("NotAllowedError") || message.toLowerCase().includes("permission")
        ? "CrewBot’s microphone request was blocked. This Linux install asks inside CrewBot, not through a per-app GNOME setting. Check the system microphone privacy switch and input device, then try again."
        : message);
    }
  };

  const toggleVoiceInput = () => {
    if (!voiceModeRef.current) {
      if (voiceConsentAccepted) void startVoiceMode();
      else setVoiceConsentOpen(true);
      return;
    }
    setVoiceConsentOpen(false);
    const pending = voicePendingRef.current.trim() || pendingVoiceText.trim();
    if (pending) queueVoicePhrase(pending);
    setPendingVoiceText("");
    stopVoiceMode();
  };

  const answerApproval = async (approved: boolean, allowForTask = false, confirmed = false) => {
    if (!approval || approvalBusy) return;
    const currentApproval = approval;
    setApprovalBusy(true);
    setApprovalHint("");
    try {
      const result = await api.decideMcpApproval(currentApproval.approval_id, approved, allowForTask, confirmed);
      if (result.second_confirmation_required) {
        setApproval((current) => current?.approval_id === currentApproval.approval_id
          ? { ...current, first_approval_received: true }
          : current);
        setApprovalHint("First approval recorded. Confirm the same action to let CrewBot Assistant proceed.");
      } else {
        setApproval((current) => current?.approval_id === currentApproval.approval_id ? null : current);
        setApprovalHint(approved ? "Approved." : "Declined.");
      }
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not update the approval.");
    } finally {
      setApprovalBusy(false);
    }
  };

  const sendContent = async (content: string, fromVoice = false) => {
    const trimmedContent = content.trim();
    if (!trimmedContent || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const activeScreenSession = screenSessionRef.current;
    const screenSessionId = activeScreenSession.ready ? activeScreenSession.session?.id : undefined;
    setError("");
    setApproval(null);
    setApprovalHint("");
    setVisibleReply("");
    setNotice("");
    const controller = new AbortController();
    abortRef.current = controller;
    let responseText = "";
    let completed = false;
    let hadError = false;
    const onEvent = (streamEvent: StreamEvent) => {
      switch (streamEvent.type) {
        case "start":
          if (typeof streamEvent.conversation_id === "string") {
            conversationIdRef.current = streamEvent.conversation_id;
            setConversationId(streamEvent.conversation_id);
          }
          break;
        case "delta":
          responseText += typeof streamEvent.text === "string" ? streamEvent.text : "";
          break;
        case "mcp_approval_required":
          setApproval(streamEvent as unknown as McpApprovalRequest);
          setApprovalHint("");
          break;
        case "mcp_unavailable":
          setNotice(messageFromEvent(streamEvent) || "A connected tool is unavailable.");
          break;
        case "browser_handoff_required":
          setNotice("CrewBot Assistant needs you to finish a browser step in CrewBot.");
          break;
        case "error":
          hadError = true;
          setApproval(null);
          setError(messageFromEvent(streamEvent) || "CrewBot Assistant could not finish that request.");
          break;
        case "done": {
          completed = true;
          setApproval(null);
          if (streamEvent.silent_completion === true) {
            setVisibleReply("");
            setNotice("");
            break;
          }
          const finalText = typeof streamEvent.text === "string" && streamEvent.text.trim()
            ? streamEvent.text
            : responseText;
          if (finalText.trim()) {
            setVisibleReply(finalText);
            setNotice("");
          }
          break;
        }
      }
    };
    try {
      await streamMegathread({ conversation_id: conversationIdRef.current, content: trimmedContent, screen_session_id: screenSessionId }, onEvent, controller.signal);
      if (!completed && !controller.signal.aborted && !hadError) {
        setError("CrewBot Assistant’s reply stopped before it finished.");
      }
    } catch (reason: unknown) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "CrewBot Assistant could not finish that request.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      busyRef.current = false;
      setBusy(false);
      const nextVoicePhrase = voiceQueueRef.current.shift();
      setQueuedVoiceCount(voiceQueueRef.current.length);
      if (nextVoicePhrase) void sendTextRef.current(nextVoicePhrase, true);
    }
  };
  sendTextRef.current = sendContent;

  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busyRef.current || voiceQueueRef.current.length > 0) return;
    setDraft("");
    setComposerOpen(false);
    void sendTextRef.current(content);
  };

  const dismissResponse = () => {
    setVisibleReply("");
    setNotice("");
    setError("");
    setApprovalHint("");
  };

  return (
    <main
      className={`megathread-pet-window${dragging ? " megathread-pet-window--dragging" : ""}`}
      aria-busy={busy || screenSession.busy}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      {voiceConsentOpen && (
        <div className="megathread-pet-consent-backdrop">
          <section className="megathread-pet-consent" role="dialog" aria-modal="true" aria-labelledby="megathread-voice-consent-title" aria-describedby="megathread-voice-consent-copy">
            <div className="megathread-pet-consent-icon"><AudioLines aria-hidden="true" /></div>
            <div className="megathread-pet-consent-copy">
              <h2 id="megathread-voice-consent-title">Use your microphone?</h2>
              <p id="megathread-voice-consent-copy">Speech is transcribed on this device. Audio stays here; only recognized text is used in chat. CrewBot remembers your choice on this device.</p>
            </div>
            <div className="megathread-pet-consent-actions">
              <button type="button" className="megathread-pet-consent-cancel" onClick={() => setVoiceConsentOpen(false)}>Decline</button>
              <button ref={consentAllowRef} type="button" className="megathread-pet-consent-allow" onClick={() => { saveVoiceConsent(); setVoiceConsentAccepted(true); setVoiceConsentOpen(false); void startVoiceMode(); }}>Allow</button>
            </div>
          </section>
        </div>
      )}

      <section className={`megathread-island${busy || screenSession.busy ? " megathread-island--busy" : ""}${voiceMode ? " megathread-island--listening" : ""}`} aria-label="CrewBot Assistant controls">
        <div className="megathread-island-leading">
          <button type="button" className="megathread-island-avatar" onPointerDown={startPetDrag} aria-label="Drag CrewBot Assistant window" title="Drag to move">
            <AgentAvatar name="CrewBot Assistant" color={appearance.color} avatarStyle={appearance.avatar_style} size={42} animated />
          </button>
          {(busy || screenSession.busy) && (
            <span className="megathread-island-status" role="status" aria-live="polite">
              <span className="megathread-island-activity" aria-hidden="true">
                {Array.from({ length: 8 }, (_, index) => (
                  <i
                    key={index}
                    style={{
                      opacity: 1 - index * 0.1,
                      transform: `rotate(${index * 45}deg) translateY(-5px)`,
                    }}
                  />
                ))}
              </span>
              <span className="sr-only">{screenSession.busy ? "Starting screen session" : approval ? "Waiting for approval" : "CrewBot Assistant is working"}</span>
            </span>
          )}
        </div>

        <div className="megathread-island-center">
          {voiceMode && voiceProgress !== null && voiceProgress < 100 && (
            <progress className="megathread-island-progress" max={100} value={voiceProgress} aria-label="Speech model download progress" />
          )}
          <div className="megathread-island-live" aria-live="polite">
            {voiceMode && (
              <span ref={voiceWaveRef} className="megathread-island-wave" role="img" aria-label={voiceStatus || "Listening locally"}>
                {Array.from({ length: 9 }, (_, index) => <i key={index} style={{ "--wave-index": index } as CSSProperties} />)}
              </span>
            )}
            <span className={`megathread-island-transcript${pendingVoiceText ? " megathread-island-transcript--heard" : ""}`} title={pendingVoiceText || undefined}>
              {voiceMode
                ? pendingVoiceText || "Ready when you are ready"
                : screenSession.session?.state === "starting" && screenSession.session.desktop_control_enabled
                  ? "Starting desktop control…"
                : busy
                  ? ""
                  : "Ready when you are ready"}
            </span>
          </div>
        </div>

        <div className="megathread-island-controls">
        <button
          type="button"
          className={`megathread-island-button${screenSession.running ? " megathread-island-button--active" : ""}`}
          onClick={() => void (screenSession.running ? screenSession.stop() : screenSession.start(conversationId, desktopControlRequested))}
          disabled={busy || screenSession.busy || screenSession.session?.state === "stopping" || (!screenSession.running && (screenSession.capabilities?.supported !== true || !megathreadSupportsImages))}
          aria-label={screenSession.running ? "Stop screen session" : "Start screen session"}
          aria-pressed={screenSession.running}
          title={screenSession.running ? "Stop screen sharing" : "Share a screen or window"}
        >
          {screenSession.busy ? <LoaderCircle className="megathread-pet-spinner" aria-hidden="true" /> : <MonitorUp aria-hidden="true" />}
        </button>
        <button type="button" className={`megathread-island-button megathread-island-voice-button${voiceMode ? " megathread-island-button--active" : ""}`} onClick={toggleVoiceInput} aria-label={voiceMode ? "Stop voice mode" : "Start voice mode"} aria-pressed={voiceMode} title={voiceMode ? voiceStatus || "Stop local voice recognition" : "Start local voice recognition"}>
          {voiceMode ? <Mic aria-hidden="true" /> : <AudioLines aria-hidden="true" />}
        </button>
        <button
          type="button"
          className={`megathread-island-button${composerOpen ? " megathread-island-button--active" : ""}`}
          onClick={() => setComposerOpen((open) => !open)}
          aria-label={composerOpen ? "Close text composer" : "Open text composer"}
          aria-expanded={composerOpen}
          aria-controls={composerOpen ? "megathread-island-composer" : undefined}
          title={composerOpen ? "Close text input" : "Open text input"}
        >
          <MessageSquareText aria-hidden="true" />
        </button>
        <button type="button" className="megathread-island-button" onPointerDown={(event) => event.stopPropagation()} onClick={() => hide()} aria-label="Close CrewBot Assistant" title="Close CrewBot Assistant">
          <X aria-hidden="true" />
        </button>
        </div>
      </section>

      {composerOpen && (
        <form id="megathread-island-composer" className="megathread-composer-island" onSubmit={(event) => void sendMessage(event)}>
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") setComposerOpen(false); }}
            placeholder="Message CrewBot Assistant…"
            aria-label="Message CrewBot Assistant"
            disabled={busy || queuedVoiceCount > 0}
            maxLength={16000}
          />
          <button type="submit" disabled={!draft.trim() || busy || queuedVoiceCount > 0} aria-label="Send message to CrewBot Assistant" title="Send">
            <Send aria-hidden="true" />
          </button>
        </form>
      )}

      {responsePanelVisible && (
        <aside className={`megathread-response${error ? " megathread-response--error" : ""}`} role="status" aria-live="polite">
          <p>{responseText}</p>
          <button type="button" onClick={dismissResponse} aria-label="Dismiss CrewBot Assistant response" title="Dismiss">
            <X aria-hidden="true" />
          </button>
        </aside>
      )}

      <span className="sr-only" role="status" aria-live="polite">
        {voiceMode ? `${voiceStatus}${pendingVoiceText ? `, pending ${pendingVoiceText}` : ""}${queuedVoiceCount ? `, ${queuedVoiceCount} queued` : ""}` : ""}
      </span>

      {(screenSession.error || screenSession.session?.error) && (
        <div className="megathread-island-feedback" role="status" aria-live="polite">
          {screenSession.error || screenSession.session?.error}
        </div>
      )}

      {approval && (
        <aside className="megathread-pet-approval" aria-live="polite">
          <strong>Approve {approval.tool_name}?</strong>
          {approval.tool_description && <p>{approval.tool_description}</p>}
          {approval.danger_reason && <p>{approval.danger_reason} This action always needs approval.</p>}
          {Object.keys(approval.arguments ?? {}).length > 0 && (
            <details>
              <summary>Review requested parameters</summary>
              <pre style={{ maxHeight: 120, overflowY: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {JSON.stringify(approval.arguments, null, 2)}
              </pre>
            </details>
          )}
          {approval.task_approval_label && !approval.requires_second_approval && (
            <p>Allow {approval.task_approval_label} for this reply to avoid repeated prompts. The grant expires when the reply ends.</p>
          )}
          {approval.requires_second_approval && (
            <p>{approval.first_approval_received ? "Confirm the same action again to proceed." : "This action requires two approvals."}</p>
          )}
          <div>
            <button type="button" onClick={() => void answerApproval(false)} disabled={approvalBusy}>Deny</button>
            {approval.task_approval_label && !approval.requires_second_approval && (
              <button type="button" onClick={() => void answerApproval(true, true)} disabled={approvalBusy}>
                Allow for this reply
              </button>
            )}
            {!(approval.task_approval_label === "Local Access" && !approval.requires_second_approval) && (
              <button type="button" onClick={() => void answerApproval(true, false, Boolean(approval.first_approval_received))} disabled={approvalBusy}>
                {approval.requires_second_approval && approval.first_approval_received ? "Confirm action" : "Allow once"}
              </button>
            )}
          </div>
        </aside>
      )}
    </main>
  );
}
