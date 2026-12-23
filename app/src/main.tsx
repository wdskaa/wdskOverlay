import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { HudApp } from "./components/HudApp";
import { TrayPopupApp } from "./components/TrayPopupApp";

const hash = window.location.hash;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {hash === "#hud" ? (
      <HudApp />
    ) : hash === "#tray" ? (
      <TrayPopupApp />
    ) : (
      <App />
    )}
  </StrictMode>
);
