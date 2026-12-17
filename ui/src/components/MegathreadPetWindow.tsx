import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AudioLines, LoaderCircle, MicOff, MonitorUp, MousePointer2, PencilLine, Send, X } from "lucide-react";
import type { SttWorkerHost, TranscriptEventListener } from "@moonshine-ai/moonshine-wasm";
import { api, type McpApprovalRequest, streamMegathread, type StreamEvent } from "../api";
import AgentAvatar from "./AgentAvatar";
import { useScreenSession } from "../hooks/useScreenSession";

const MEGATHREAD_AGENT_ID = "loom-megathread";
const STOP_VOICE_PHRASE = /\bstop[\s,]+mega[\s,]*thread\b/i;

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
class LoomVoiceCapture extends AudioWorkletProcessor {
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
registerProcessor("loom-voice-capture", LoomVoiceCapture);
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
  const [appearance, setAppearance] = useState({ color: "#8869d8", avatar_style: "megathread" });
  const [visibleReply, setVisibleReply] = useState("");
  const [draft, setDraft] = useState("");
  const [composerOpen, setComposerOpen] = useState(true);
  const [desktopControlRequested, setDesktopControlRequested] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const voiceModeRef = useRef(false);
  const voiceGenerationRef = useRef(0);
  const voiceEngineRef = useRef<VoiceEngine | null>(null);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [voiceProgress, setVoiceProgress] = useState<number | null>(null);
  const [queuedVoiceCount, setQueuedVoiceCount] = useState(0);
  const [pendingVoiceText, setPendingVoiceText] = useState("");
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
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let disposed = false;
    void api.megathreadHistory().then((history) => {
      if (disposed) return;
      conversationIdRef.current = history.conversation_id;
      setConversationId(history.conversation_id);
      const lastReply = [...history.messages].reverse().find((message) => message.role === "assistant");
      if (lastReply) {
        setVisibleReply(lastReply.content);
      }
    }).catch((reason: unknown) => {
      if (!disposed) setError(reason instanceof Error ? reason.message : "Could not load Megathread.");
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
    void api.ensureMegathreadAgent().then(({ agent }) => {
      if (!disposed) {
        setAppearance({ color: agent.color, avatar_style: agent.avatar_style });
        setMegathreadSupportsImages(agent.supports_images === true);
      }
    }).catch(() => {});
    void listen<{ color: string; avatar_style: string }>("loom-megathread-appearance", (event) => {
      setAppearance(event.payload);
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    }).catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (composerOpen) inputRef.current?.focus();
  }, [composerOpen]);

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

  const visibleMessage = visibleReply || notice;

  const startPetDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    setDragging(true);
    void getCurrentWindow().startDragging().catch(() => setDragging(false));
  };

  const hide = async () => {
    await screenSession.stop();
    await invoke("set_megathread_pet_visible", { visible: false }).catch(() => {});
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
      setNotice("Voice mode stopped after “stop Megathread.”");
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
    }, waitingForStopPhrase ? 2500 : 850);
  }, [queueVoicePhrase, stopVoiceMode]);
  processVoiceLineRef.current = processVoiceLine;

  const startVoiceMode = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This webview cannot access a microphone. You can keep typing here.");
      setComposerOpen(true);
      return;
    }
    setError("");
    setNotice("");
    setComposerOpen(true);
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
    try {
      const { ModelArch, SttWorkerHost, sttWorkerSupported } = await import("@moonshine-ai/moonshine-wasm");
      if (!sttWorkerSupported()) throw new Error("This webview does not support local voice processing.");

      const host = new SttWorkerHost();
      const streamId = `loom-megathread-${generation}`;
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
      await host.loadTranscriber({
        transcriberId: streamId,
        modelArch: ModelArch.TinyStreaming,
        source: { kind: "catalog", language: "en" },
      });
      if (!isCurrent()) {
        if (voiceEngineRef.current === engine) voiceEngineRef.current = null;
        await disposeVoiceEngine(engine);
        return;
      }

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
      await host.start(streamId);
      engine.streamStarted = true;
      if (!isCurrent()) {
        if (voiceEngineRef.current === engine) voiceEngineRef.current = null;
        await disposeVoiceEngine(engine);
        return;
      }

      setVoiceStatus("Waiting for microphone permission");
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!isCurrent()) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      engine.mediaStream = mediaStream;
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
        const workletUrl = URL.createObjectURL(new Blob([VOICE_CAPTURE_WORKLET], { type: "application/javascript" }));
        try {
          await audioContext.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }
        if (!isCurrent()) return;
        const captureNode = new AudioWorkletNode(audioContext, "loom-voice-capture", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        engine.captureNode = captureNode;
        captureNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
          if (isCurrent() && event.data.length) host.addAudio(streamId, event.data, 16000);
        };
        sourceNode.connect(captureNode);
        captureNode.connect(muteNode);
      } else {
        const resample = makeFallbackResampler(audioContext.sampleRate);
        const scriptNode = audioContext.createScriptProcessor(4096, 1, 1);
        engine.scriptNode = scriptNode;
        scriptNode.onaudioprocess = (event) => {
          if (!isCurrent()) return;
          const audio = resample(event.inputBuffer.getChannelData(0));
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
      const message = reason instanceof Error ? reason.message : "Could not start local voice recognition.";
      setError(message.includes("NotAllowedError") || message.toLowerCase().includes("permission")
        ? "Microphone access was denied. Allow Loom to use the microphone, then try again."
        : `Local voice recognition could not start: ${message}`);
    }
  };

  const toggleVoiceInput = () => {
    if (!voiceModeRef.current) {
      void startVoiceMode();
      return;
    }
    const pending = voicePendingRef.current.trim() || pendingVoiceText.trim();
    if (pending) queueVoicePhrase(pending);
    setPendingVoiceText("");
    stopVoiceMode();
    setNotice("Voice mode stopped.");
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
        setApprovalHint("First approval recorded. Confirm the same action to let Megathread proceed.");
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
    setNotice(fromVoice ? "Voice request sent." : "");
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
          setNotice("Megathread needs you to finish a browser step in Loom.");
          break;
        case "error":
          hadError = true;
          setApproval(null);
          setError(messageFromEvent(streamEvent) || "Megathread could not finish that request.");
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
        setError("Megathread’s reply stopped before it finished.");
      }
    } catch (reason: unknown) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Megathread could not finish that request.");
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
    void sendTextRef.current(content);
  };

  return (
    <main
      className={`megathread-pet-window${dragging ? " megathread-pet-window--dragging" : ""}`}
      aria-busy={busy || screenSession.busy}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      <button type="button" className="megathread-pet-close" onClick={() => void hide()} aria-label="Hide Megathread pet" title="Hide pet">
        <X aria-hidden="true" />
      </button>

      <section className="megathread-pet-stage" aria-label="Megathread pet">
        <div className={`megathread-pet-orbit${busy || screenSession.busy ? " megathread-pet-orbit--active" : ""}`}>
          <button type="button" className="megathread-pet-face" onPointerDown={startPetDrag} onClick={() => setComposerOpen(true)} aria-label="Drag or message Megathread" title="Drag to move, click to message">
            <AgentAvatar name="Megathread" color={appearance.color} avatarStyle={appearance.avatar_style} size={78} />
          </button>
        </div>
        {(busy || screenSession.busy) && (
          <div className="megathread-pet-working" role="status" aria-live="polite">
            <LoaderCircle className="megathread-pet-working-spinner" aria-hidden="true" />
            <span>{screenSession.busy ? "Starting screen…" : approval ? "Waiting for approval…" : "Working…"}</span>
          </div>
        )}
        {!busy && !screenSession.busy && (error || visibleMessage) && (
          <div className={`megathread-pet-message${error ? " megathread-pet-message--error" : ""}`} role="status" aria-live="polite">
            <span>{error || visibleMessage}</span>
          </div>
        )}
      </section>

      <div className="megathread-pet-controls" role="group" aria-label="Megathread controls">
        <button type="button" className="megathread-pet-control" onClick={() => setComposerOpen((open) => !open)} aria-label="Text Megathread" aria-expanded={composerOpen} title="Text Megathread">
          <PencilLine aria-hidden="true" />
          <span>Text</span>
        </button>
        <span className="megathread-pet-divider" aria-hidden="true" />
        <button
          type="button"
          className={`megathread-pet-control${screenSession.running ? " megathread-pet-control--active" : ""}`}
          onClick={() => void (screenSession.running ? screenSession.stop() : screenSession.start(conversationId, desktopControlRequested))}
          disabled={busy || screenSession.busy || screenSession.session?.state === "stopping" || (!screenSession.running && (screenSession.capabilities?.supported !== true || !megathreadSupportsImages))}
          aria-label={screenSession.running ? "Stop screen session" : "Start screen session"}
          aria-pressed={screenSession.running}
          title={screenSession.running ? "Stop live screen capture and control. GNOME may reuse your input consent until Loom closes." : "Choose a screen or window. Pointer and keyboard control are on by default; uncheck below for read-only sharing."}
        >
          {screenSession.busy ? <LoaderCircle className="megathread-pet-spinner" aria-hidden="true" /> : <MonitorUp aria-hidden="true" />}
          <span>{screenSession.session?.state === "stopping" ? "Stopping…" : screenSession.busy ? "Starting…" : screenSession.running ? "Stop screen" : "Screen"}</span>
        </button>
        <span className="megathread-pet-divider" aria-hidden="true" />
        <button type="button" className={`megathread-pet-control${voiceMode ? " megathread-pet-control--active" : ""}`} onClick={toggleVoiceInput} aria-label={voiceMode ? "Stop voice mode" : "Start continuous voice mode; recognized speech is sent automatically"} aria-pressed={voiceMode} title={voiceMode ? "Listening continuously. Phrases are sent after a short pause. Say ‘stop Megathread’ or press Stop." : "Turn on hands-free local voice. The first use downloads the small English speech model."}>
          {voiceMode ? <MicOff aria-hidden="true" /> : <AudioLines aria-hidden="true" />}
          <span>{voiceMode ? voiceStatus.startsWith("Listening") ? "Listening" : "Starting…" : "Voice"}</span>
        </button>
      </div>

      {voiceMode && (
        <div className="megathread-pet-voice-status" role="status" aria-live="polite">
          <span>{voiceStatus || "Preparing local voice recognition"}</span>
          {voiceProgress !== null && voiceProgress < 100 && <progress max={100} value={voiceProgress} aria-label="Local speech model download progress" />}
          <span>
            {pendingVoiceText ? `Sending after a pause: “${pendingVoiceText}”` : "Say “stop Megathread” to stop"}
            {queuedVoiceCount > 0 ? ` · ${queuedVoiceCount} queued` : ""}
          </span>
          <span className="megathread-pet-voice-privacy">Audio is transcribed locally and is not sent to your model provider. Megathread receives only the recognized text.</span>
        </div>
      )}

      {screenSession.capabilities?.desktop_control && !screenSession.running && (
        <label className="megathread-pet-control-grant">
          <input
            type="checkbox"
            checked={desktopControlRequested}
            onChange={(event) => setDesktopControlRequested(event.target.checked)}
            disabled={busy || screenSession.busy}
          />
          <MousePointer2 aria-hidden="true" />
          <span>Allow Megathread to click and type</span>
          <small>on by default for this session; sensitive actions ask first</small>
        </label>
      )}

      {(screenSession.running || screenSession.error || (!megathreadSupportsImages && screenSession.capabilities?.supported)) && (
        <div className="megathread-pet-screen-note">
          {screenSession.frame && <img src={screenSession.frame.data_url} alt="Latest local screen frame" />}
          <span>
            {screenSession.session?.state === "stopping"
              ? "Stopping screen capture…"
              : screenSession.error
              ? screenSession.error
              : screenSession.session?.error
              ? screenSession.session.error
              : !megathreadSupportsImages
                ? "Enable image input for Megathread’s configured model in Integrations before sharing."
                : screenSession.session?.state === "starting"
                  ? screenSession.frame
                    ? "Screen frame received. Desktop control becomes available once the operating system grants input."
                    : screenSession.capabilities?.system_picker
                      ? desktopControlRequested
                        ? "Choose a screen. GNOME may ask for input consent the first time; it can reuse that grant while Loom stays open."
                        : "Choose a screen or window in GNOME's prompt. Text can be sent while the first frame loads."
                      : desktopControlRequested
                        ? screenSession.capabilities?.platform === "macos"
                          ? "Allow Screen Recording and Accessibility for Loom in System Settings."
                          : "Approve screen capture and desktop input permission."
                        : "Approve the operating system's screen-capture permission. Text can be sent while the first frame loads."
                  : screenSession.frame
                  ? screenSession.session?.desktop_control_enabled
                    ? screenSession.capabilities?.system_picker
                      ? "Desktop control is active using your normal cursor. GNOME may remember input consent until Loom closes. Navigation and editing are allowed; sensitive actions ask first."
                      : "Desktop control is active using your normal cursor. Navigation and editing are allowed; sensitive actions ask first."
                    : "Read-only screen sharing is active. Stop and restart with ‘Allow Megathread to click and type’ for desktop control. Voice phrases are sent automatically after a short pause."
                    : "Screen sharing is starting. You can send text now; messages sent before the first frame will not include a screen image."}
          </span>
          {screenSession.running && (
            <button type="button" onClick={() => void screenSession.stop()} disabled={screenSession.busy} aria-label="Stop screen session" title="Stop screen session">
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {composerOpen && (
        <form className="megathread-pet-composer" onSubmit={(event) => void sendMessage(event)}>
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={voiceMode ? "Voice mode is listening…" : "Message Megathread…"}
            aria-label="Message Megathread"
            disabled={busy || queuedVoiceCount > 0}
            maxLength={16000}
          />
          <button type="submit" disabled={!draft.trim() || busy || queuedVoiceCount > 0} aria-label="Send message to Megathread" title="Send">
            <Send aria-hidden="true" />
          </button>
        </form>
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
      {approvalHint && !approval && <span className="megathread-pet-hint" role="status">{approvalHint}</span>}
    </main>
  );
}
