import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

const App = lazy(() => import("./App"));
const MegathreadPetWindow = lazy(() => import("./components/MegathreadPetWindow"));

function StartupSplash() {
  return (
    <div className="loom-app-startup" role="status" aria-label="Opening Loom">
      <span className="loom-app-startup__mark" aria-hidden="true" />
      <span>Opening Loom</span>
    </div>
  );
}

document.documentElement.classList.add("dark");
const isMegathreadPet = new URLSearchParams(window.location.search).get("loom-window") === "megathread-pet";
if (isMegathreadPet) document.documentElement.classList.add("megathread-window");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={isMegathreadPet ? null : <StartupSplash />}>
      {isMegathreadPet ? <MegathreadPetWindow /> : <App />}
    </Suspense>
  </React.StrictMode>,
);
