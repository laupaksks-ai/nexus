import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/jetbrains-mono/400.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { CoreProvider } from "./lib/core-context";
import { VoiceProvider } from "./lib/voice-context";
import "./styles/app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CoreProvider>
      <VoiceProvider>
        <App />
      </VoiceProvider>
    </CoreProvider>
  </StrictMode>,
);
