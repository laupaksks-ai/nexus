// Bundled fonts (npm @fontsource): renders work offline and are identical on every machine.
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/800.css";
import "@fontsource/anton/400.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/bodoni-moda/500.css";
import "@fontsource/archivo-black/400.css";
import { continueRender, delayRender } from "remotion";

const FAMILIES = [
  "700 40px 'Space Grotesk'", "500 40px 'Space Grotesk'", "400 40px 'Space Grotesk'",
  "400 40px 'JetBrains Mono'", "600 40px 'JetBrains Mono'", "300 40px Inter", "400 40px Inter",
  "600 40px Inter", "800 40px Inter", "400 40px Anton", "600 40px 'Cormorant Garamond'",
  "500 40px 'Bodoni Moda'", "400 40px 'Archivo Black'",
];

if (typeof document !== "undefined") {
  const handle = delayRender("Loading fonts");
  Promise.all(FAMILIES.map((f) => document.fonts.load(f)))
    .catch(() => undefined)
    .then(() => continueRender(handle));
}
