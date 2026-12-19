import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import LoomDesktopChrome from "./components/LoomDesktopChrome";

const App = lazy(() => import("./App"));
const MegathreadPetWindow = lazy(() => import("./components/MegathreadPetWindow"));
const AgentCursorOverlay = lazy(() => import("./components/AgentCursorOverlay"));

document.documentElement.classList.add("dark");
const windowKind = new URLSearchParams(window.location.search).get("loom-window");
const isMegathreadPet = windowKind === "megathread-pet";
const isAgentCursor = windowKind === "agent-cursor";
if (isMegathreadPet) document.documentElement.classList.add("megathread-window");
if (isAgentCursor) document.documentElement.classList.add("agent-cursor-window");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {isMegathreadPet ? <MegathreadPetWindow /> : isAgentCursor ? <AgentCursorOverlay /> : <App />}
    </Suspense>
    {!isAgentCursor && <LoomDesktopChrome />}
  </React.StrictMode>,
);
