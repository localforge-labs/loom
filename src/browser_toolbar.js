/*
 * Injected into CrewBot's separate browser window.
 *
 * The toolbar uses normal web navigation for its own controls. The Rust
 * navigation handler recognises the reserved host, validates the per-window
 * token, and closes the window or opens the current page in the default
 * browser. The page itself never receives Tauri API access.
 */
(function () {
  "use strict";

  if (window.top !== window) return;

  var TOKEN = "__CREWBOT_BROWSER_TOKEN__";
  var BAR_ID = "__crewbot_browser_bar";
  var CONTROL_ORIGIN = "https://crewbot-browser.invalid";

  function controlUrl(path, suffix) {
    return (
      CONTROL_ORIGIN +
      path +
      "?token=" +
      encodeURIComponent(TOKEN) +
      (suffix || "")
    );
  }

  function makeButton(label, title, action) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.style.cssText = [
      "appearance:none",
      "border:0",
      "background:transparent",
      "color:#fafafa",
      "width:32px",
      "height:32px",
      "padding:0",
      "border-radius:999px",
      "cursor:pointer",
      "font:600 16px/1 system-ui,-apple-system,'Segoe UI',sans-serif",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "outline:none",
      "pointer-events:auto !important",
      "visibility:visible !important",
    ].join(";");

    button.addEventListener("mouseenter", function () {
      button.style.background = "rgba(255,255,255,.14)";
    });
    button.addEventListener("mouseleave", function () {
      button.style.background = "transparent";
    });
    button.addEventListener("focus", function () {
      button.style.background = "rgba(255,255,255,.14)";
    });
    button.addEventListener("blur", function () {
      button.style.background = "transparent";
    });
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      action();
    });

    return button;
  }

  function addBar() {
    if (document.getElementById(BAR_ID)) return;
    var host = document.documentElement || document.body;
    if (!host) return;

    var bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.setAttribute("data-crewbot-browser-bar", "true");
    bar.style.cssText = [
      "position:fixed !important",
      "left:50% !important",
      "bottom:18px !important",
      "transform:translateX(-50%) !important",
      "z-index:2147483647 !important",
      "display:flex !important",
      "align-items:center !important",
      "gap:2px !important",
      "padding:4px !important",
      "border-radius:999px !important",
      "border:1px solid rgba(255,255,255,.16) !important",
      "background:rgba(24,24,27,.9) !important",
      "box-shadow:0 12px 32px rgba(0,0,0,.35) !important",
      "backdrop-filter:blur(12px) !important",
      "font:500 12px/1 system-ui,-apple-system,'Segoe UI',sans-serif !important",
      "color:#fafafa !important",
      "user-select:none !important",
      "pointer-events:auto !important",
      "visibility:visible !important",
      "opacity:1 !important",
    ].join(";");

    bar.appendChild(
      makeButton("\u2039", "Back", function () {
        history.back();
      }),
    );
    bar.appendChild(
      makeButton("\u203a", "Forward", function () {
        history.forward();
      }),
    );
    bar.appendChild(
      makeButton("\u21bb", "Reload", function () {
        location.reload();
      }),
    );

    var divider = document.createElement("span");
    divider.setAttribute("aria-hidden", "true");
    divider.style.cssText =
      "width:1px;height:18px;margin:0 2px;background:rgba(255,255,255,.16);flex:none;";
    bar.appendChild(divider);

    bar.appendChild(
      makeButton("\u2197", "Open in default browser", function () {
        location.href = controlUrl(
          "/open",
          "&url=" + encodeURIComponent(location.href),
        );
      }),
    );
    bar.appendChild(
      makeButton("\u00d7", "Close CrewBot browser", function () {
        location.href = controlUrl("/close");
      }),
    );

    host.appendChild(bar);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", addBar, { once: true });
  } else {
    addBar();
  }

  window.addEventListener("pageshow", addBar);
  window.addEventListener(
    "keydown",
    function (event) {
      if (!event.altKey) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        history.back();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        history.forward();
      }
    },
    true,
  );
})();
