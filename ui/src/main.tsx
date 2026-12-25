import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import CrewBotDesktopChrome from "./components/CrewBotDesktopChrome";

const App = lazy(() => import("./App"));
const MegathreadPetWindow = lazy(() => import("./components/MegathreadPetWindow"));

document.documentElement.classList.add("dark");
const windowKind = new URLSearchParams(window.location.search).get("crewbot-window");
const isMegathreadPet = windowKind === "megathread-pet";
if (isMegathreadPet) document.documentElement.classList.add("megathread-window");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {isMegathreadPet ? <MegathreadPetWindow /> : <App />}
    </Suspense>
    <CrewBotDesktopChrome />
  </React.StrictMode>,
);
