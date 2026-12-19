import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type CursorState = {
  token: number;
  state: "move" | "click" | "drag" | "scroll" | "type" | "key";
  x: number;
  y: number;
  toX: number | null;
  toY: number | null;
};

type RenderedCursor = CursorState & {
  fromX: number;
  fromY: number;
  visible: boolean;
};

const CURSOR_EVENT = "loom-agent-cursor";

/** A lightweight pointer skin over the desktop without taking pointer focus. */
export default function AgentCursorOverlay() {
  const [cursor, setCursor] = useState<RenderedCursor | null>(null);
  const latestToken = useRef(0);
  const timers = useRef<number[]>([]);
  const animationFrame = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    const clearTimers = () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current = [];
      if (animationFrame.current !== null) {
        window.cancelAnimationFrame(animationFrame.current);
        animationFrame.current = null;
      }
    };

    const show = (payload: CursorState) => {
      if (!active || payload.token <= latestToken.current) return;
      latestToken.current = payload.token;
      clearTimers();

      const fromX = payload.x;
      const fromY = payload.y;
      const next: RenderedCursor = {
        ...payload,
        fromX,
        fromY,
        // Start at the press point so the following animation frame visibly
        // carries the pointer through the drag instead of jumping to its end.
        x: fromX,
        y: fromY,
        visible: true,
      };
      setCursor(next);

      if (payload.state === "drag" && payload.toX !== null && payload.toY !== null) {
        animationFrame.current = window.requestAnimationFrame(() => {
          setCursor((current) => current?.token === payload.token
            ? { ...current, x: payload.toX!, y: payload.toY! }
            : current);
        });
      }

      timers.current.push(window.setTimeout(() => {
        setCursor((current) => current?.token === payload.token
          ? { ...current, visible: false }
          : current);
      }, payload.state === "drag" ? 1320 : 1180));
      timers.current.push(window.setTimeout(() => {
        void invoke("hide_agent_cursor_overlay", { token: payload.token });
      }, payload.state === "drag" ? 1580 : 1420));
    };

    void (async () => {
      unlisten = await listen<CursorState>(CURSOR_EVENT, (event) => show(event.payload));
      if (!active) {
        unlisten();
        return;
      }
      // Replaying the most recent state covers the first action while this
      // lightweight overlay webview is still starting up.
      const latest = await invoke<CursorState | null>("agent_cursor_overlay_ready");
      if (latest) show(latest);
    })();

    return () => {
      active = false;
      clearTimers();
      unlisten?.();
    };
  }, []);

  if (!cursor) return null;
  const drag = cursor.state === "drag";

  return (
    <div className={`agent-cursor-stage ${cursor.visible ? "is-visible" : "is-leaving"}`} aria-hidden="true">
      {drag && cursor.toX !== null && cursor.toY !== null && (
        <svg className="agent-cursor-trail" aria-hidden="true">
          <line x1={cursor.fromX} y1={cursor.fromY} x2={cursor.toX} y2={cursor.toY} />
        </svg>
      )}
      <div
        className={`agent-pointer agent-pointer-${cursor.state}`}
        style={{ transform: `translate3d(${cursor.x - 4}px, ${cursor.y - 2}px, 0)` }}
      >
        {cursor.state === "click" && <span className="agent-pointer-click-ring" />}
        {cursor.state === "scroll" && (
          <span className="agent-pointer-scroll-mark" aria-hidden="true"><i /><i /><i /></span>
        )}
        {(cursor.state === "type" || cursor.state === "key") && (
          <span className={`agent-pointer-input-mark agent-pointer-${cursor.state}-mark`} aria-hidden="true">
            {cursor.state === "type" ? "I" : "⌘"}
          </span>
        )}
        <svg className="agent-pointer-glyph" width="34" height="42" viewBox="0 0 34 42" fill="none">
          <path className="agent-pointer-shadow" d="M4 2.5V29l7.2-6.8 5.1 12.1 5.1-2.1-5.2-12.1 10-.7L4 2.5Z" />
          <path className="agent-pointer-fill" d="M4 2.5V29l7.2-6.8 5.1 12.1 5.1-2.1-5.2-12.1 10-.7L4 2.5Z" />
          <path className="agent-pointer-fold" d="m11.2 22.2 5.1-4.3 5.2 12.1-3.2 1.3-7.1-9.1Z" />
        </svg>
      </div>
    </div>
  );
}
