import { useEffect, useRef, useState } from "react";

type MenuAction = { label: string; shortcut?: string; run: () => void };
type ContextMenuState = { x: number; y: number; items: MenuAction[] } | null;

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall back to the WebKit clipboard command when clipboard permissions are not exposed.
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("aria-hidden", "true");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.append(helper);
  helper.select();
  document.execCommand("copy");
  helper.remove();
}

/** Replaces WebKit's plain title hints and context menu inside CrewBot's own UI. */
export default function CrewBotDesktopChrome() {
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const showTimer = useRef<number | null>(null);

  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;

    const upgradeTitle = (element: Element) => {
      if (element.matches("iframe") || element.closest(".crewbot-browser-content, [data-native-context-menu]")) return;
      const title = element.getAttribute("title")?.trim();
      if (!title) return;
      const hasAccessibleName = Boolean(
        element.getAttribute("aria-label")
        || element.getAttribute("aria-labelledby")
        || element.textContent?.trim()
        || (element instanceof HTMLInputElement && element.value),
      );
      if (!hasAccessibleName && element.matches("button, input, [role='button'], [role='menuitem']")) {
        element.setAttribute("aria-label", title);
      } else if (!element.hasAttribute("aria-description")) {
        element.setAttribute("aria-description", title);
      }
      element.setAttribute("data-crewbot-tooltip", title);
      element.removeAttribute("title");
    };
    root.querySelectorAll("[title]").forEach(upgradeTitle);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof Element) upgradeTitle(record.target);
        if (record.type === "childList") {
          record.addedNodes.forEach((node) => {
            if (!(node instanceof Element)) return;
            upgradeTitle(node);
            node.querySelectorAll("[title]").forEach(upgradeTitle);
          });
        }
      }
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });

    const clearTooltip = () => {
      if (showTimer.current !== null) window.clearTimeout(showTimer.current);
      showTimer.current = null;
      setTooltip(null);
    };
    const showFor = (target: EventTarget | null, delay = 330) => {
      if (!(target instanceof Element) || !root.contains(target)) return;
      if (target.closest("iframe, .crewbot-browser-content, [data-native-context-menu]")) return;
      const trigger = target.closest<HTMLElement>("[data-crewbot-tooltip]");
      const text = trigger?.dataset.crewbotTooltip?.trim();
      if (!trigger || !text) return;
      if (showTimer.current !== null) window.clearTimeout(showTimer.current);
      showTimer.current = window.setTimeout(() => {
        const rect = trigger.getBoundingClientRect();
        const width = Math.min(320, Math.max(88, text.length * 6.5 + 28));
        const x = Math.max(10, Math.min(window.innerWidth - width - 10, rect.left + rect.width / 2 - width / 2));
        const y = rect.top > 48 ? rect.top - 39 : Math.min(window.innerHeight - 42, rect.bottom + 9);
        setTooltip({ text, x, y });
      }, delay);
    };
    const pointerOver = (event: PointerEvent) => showFor(event.target);
    const pointerOut = (event: PointerEvent) => {
      const from = event.target instanceof Element ? event.target.closest("[data-crewbot-tooltip]") : null;
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest("[data-crewbot-tooltip]") : null;
      if (from !== to) clearTooltip();
    };
    const focusIn = (event: FocusEvent) => showFor(event.target, 180);
    const focusOut = (event: FocusEvent) => {
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest("[data-crewbot-tooltip]") : null;
      const from = event.target instanceof Element ? event.target.closest("[data-crewbot-tooltip]") : null;
      if (from !== to) clearTooltip();
    };
    root.addEventListener("pointerover", pointerOver);
    root.addEventListener("pointerout", pointerOut);
    root.addEventListener("focusin", focusIn);
    root.addEventListener("focusout", focusOut);
    root.addEventListener("pointerdown", clearTooltip, true);
    window.addEventListener("resize", clearTooltip);
    window.addEventListener("scroll", clearTooltip, true);
    return () => {
      observer.disconnect();
      root.removeEventListener("pointerover", pointerOver);
      root.removeEventListener("pointerout", pointerOut);
      root.removeEventListener("focusin", focusIn);
      root.removeEventListener("focusout", focusOut);
      root.removeEventListener("pointerdown", clearTooltip, true);
      window.removeEventListener("resize", clearTooltip);
      window.removeEventListener("scroll", clearTooltip, true);
      if (showTimer.current !== null) window.clearTimeout(showTimer.current);
    };
  }, []);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const root = document.getElementById("root");
      if (!target || !root?.contains(target)) return;
      if (target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], iframe, [data-native-context-menu]")) return;
      const selection = window.getSelection()?.toString().trim() || "";
      const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
      const message = target.closest<HTMLElement>("[data-crewbot-message]")
        ?.querySelector<HTMLElement>("[data-slot='bubble-content']")?.innerText.trim() || "";
      const link = target.closest<HTMLAnchorElement>("a[href]");
      const items: MenuAction[] = [];
      if (selection) items.push({ label: "Copy selection", shortcut: `${modifier} C`, run: () => copyText(selection) });
      else if (message) items.push({ label: "Copy message", shortcut: `${modifier} C`, run: () => copyText(message) });
      if (link) items.push({ label: "Copy link", run: () => copyText(link.href) });
      items.push({
        label: "Select all",
        shortcut: `${modifier} A`,
        run: () => {
          const app = document.getElementById("root");
          if (!app) return;
          const range = document.createRange();
          range.selectNodeContents(app);
          const current = window.getSelection();
          current?.removeAllRanges();
          current?.addRange(range);
        },
      });
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(showTimer.current ?? undefined);
      setTooltip(null);
      const width = 222;
      const height = 18 + items.length * 38;
      setContextMenu({
        x: Math.max(8, Math.min(window.innerWidth - width - 8, event.clientX)),
        y: Math.max(8, Math.min(window.innerHeight - height - 8, event.clientY)),
        items,
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!contextMenu) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setContextMenu(null);
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const buttons = menuRef.current?.querySelectorAll<HTMLButtonElement>("button");
        if (!buttons?.length) return;
        const current = Array.from(buttons).indexOf(document.activeElement as HTMLButtonElement);
        const offset = event.key === "ArrowDown" ? 1 : -1;
        buttons[(current + offset + buttons.length) % buttons.length].focus();
      }
    };
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const frame = window.requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [contextMenu]);

  return (
    <>
      {tooltip && <div className="crewbot-desktop-tooltip" role="tooltip" style={{ left: tooltip.x, top: tooltip.y }}>{tooltip.text}</div>}
      {contextMenu && (
        <div ref={menuRef} className="crewbot-context-menu" role="menu" aria-label="CrewBot actions" style={{ left: contextMenu.x, top: contextMenu.y }}>
          {contextMenu.items.map((item) => (
            <button key={item.label} type="button" role="menuitem" onClick={() => { item.run(); setContextMenu(null); }}>
              <span>{item.label}</span>
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
