import { Config } from "@remotion/cli/config";

// WebGL for Three.js and @remotion/effects. "angle" uses the GPU when present
// (GTX 1660 Ti on Windows: D3D11) and falls back to SwiftShader otherwise.
Config.setChromiumOpenGlRenderer((process.env.REMOTION_GL as "angle" | "swangle" | "egl") || "angle");
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(92);
if (process.env.REMOTION_BROWSER_EXECUTABLE) {
  Config.setBrowserExecutable(process.env.REMOTION_BROWSER_EXECUTABLE);
}
