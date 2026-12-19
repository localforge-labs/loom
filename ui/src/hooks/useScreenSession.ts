import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type ScreenCaptureCapabilities,
  type ScreenCaptureFrame,
  type ScreenCaptureSession,
  type ScreenCaptureTarget,
} from "../api";

export type ScreenSessionController = {
  capabilities: ScreenCaptureCapabilities | null;
  targets: ScreenCaptureTarget[];
  selectedTargetId: string;
  setSelectedTargetId: (id: string) => void;
  session: ScreenCaptureSession | null;
  frame: ScreenCaptureFrame | null;
  busy: boolean;
  error: string;
  running: boolean;
  ready: boolean;
  start: (conversationIdOverride?: string | null, desktopControl?: boolean) => Promise<void>;
  stop: () => Promise<void>;
};

const isRunning = (session: ScreenCaptureSession | null) =>
  Boolean(session && ["starting", "active", "stopping"].includes(session.state));

export function useScreenSession({
  conversationId,
  agentIds,
}: {
  conversationId: string | null;
  agentIds: string[];
}): ScreenSessionController {
  const scopeKey = useMemo(() => [...new Set(agentIds)].sort().join("|"), [agentIds]);
  const [capabilities, setCapabilities] = useState<ScreenCaptureCapabilities | null>(null);
  const [targets, setTargets] = useState<ScreenCaptureTarget[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [session, setSession] = useState<ScreenCaptureSession | null>(null);
  const [frame, setFrame] = useState<ScreenCaptureFrame | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const frameSequence = useRef(0);
  const sessionRef = useRef<ScreenCaptureSession | null>(null);
  const scopeRef = useRef(scopeKey);
  const mountedRef = useRef(true);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const active = sessionRef.current;
      if (active && isRunning(active)) void api.stopScreenCaptureSession(active.id).catch(() => {});
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([api.screenCaptureCapabilities(), api.screenCaptureTargets()])
      .then(([nextCapabilities, targetResult]) => {
        if (cancelled) return;
        setCapabilities(nextCapabilities);
        setTargets(targetResult.targets);
        setSelectedTargetId((current) => current || targetResult.targets.find((target) => target.kind === "display")?.id || targetResult.targets[0]?.id || "");
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Screen capture is unavailable.");
      });
    return () => { cancelled = true; };
  }, []);

  const stop = useCallback(async () => {
    const active = sessionRef.current;
    if (!active || !isRunning(active)) {
      setSession(null);
      setFrame(null);
      frameSequence.current = 0;
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await api.stopScreenCaptureSession(active.id);
      let stopped = response.session;
      setSession(stopped);
      setFrame(null);
      for (let attempt = 0; stopped.state === "stopping" && attempt < 80; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
        const latest = await api.screenCaptureSession(active.id);
        stopped = latest.session;
        setSession(stopped);
      }
      frameSequence.current = 0;
      if (stopped.state === "stopped" || stopped.state === "error") {
        setSession(stopped.state === "error" ? stopped : null);
        sessionRef.current = stopped.state === "error" ? stopped : null;
        if (stopped.state === "error" && stopped.error) setError(stopped.error);
      } else {
        sessionRef.current = stopped;
        setError("Waiting for the desktop to finish stopping screen capture.");
      }
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not stop the screen session.");
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(async (conversationIdOverride?: string | null, desktopControl = false) => {
    if (agentIds.length === 0) {
      setError("Choose an Agent before starting screen sharing.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await api.startScreenCaptureSession({
        conversation_id: conversationIdOverride === undefined ? conversationId : conversationIdOverride,
        agent_ids: agentIds,
        target_id: selectedTargetId || undefined,
        desktop_control_enabled: desktopControl,
      });
      if (!mountedRef.current) {
        await api.stopScreenCaptureSession(next.session.id).catch(() => {});
        return;
      }
      frameSequence.current = 0;
      setFrame(null);
      setSession(next.session);
      sessionRef.current = next.session;
    } catch (reason: unknown) {
      if (mountedRef.current) setError(reason instanceof Error ? reason.message : "Could not start the screen session.");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [agentIds, conversationId, selectedTargetId]);

  useEffect(() => {
    if (scopeRef.current !== scopeKey) {
      const previous = sessionRef.current;
      scopeRef.current = scopeKey;
      if (previous && isRunning(previous)) {
        void stop();
      } else {
        setSession(null);
        setFrame(null);
        frameSequence.current = 0;
        sessionRef.current = null;
      }
    }
  }, [scopeKey, stop]);

  useEffect(() => {
    if (session?.conversation_id && session.conversation_id !== conversationId) {
      void stop();
    }
  }, [conversationId, session?.conversation_id, stop]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const result = await api.screenCaptureSession(session.id, frameSequence.current);
        if (cancelled) return;
        setSession(result.session);
        if (result.frame) {
          frameSequence.current = result.frame.sequence;
          setFrame(result.frame);
        }
        if (result.session.state === "error") {
          setFrame(null);
          if (result.session.error) setError(result.session.error);
        }
        if (result.session.state === "stopped") {
          setFrame(null);
          frameSequence.current = 0;
          setError("The screen session ended. Start it again to share a frame.");
        }
      } catch (reason: unknown) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not read the screen session.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [session?.id]);

  const running = isRunning(session);
  return {
    capabilities,
    targets,
    selectedTargetId,
    setSelectedTargetId,
    session,
    frame,
    busy,
    error,
    running,
    // Capture and RemoteDesktop input permissions are separate. Let callers
    // include the first received frame while the input permission dialog is
    // still pending; desktop control remains gated by the backend's active
    // state until that permission is granted.
    ready: Boolean(running && (session?.state === "starting" || session?.state === "active") && frame),
    start,
    stop,
  };
}
