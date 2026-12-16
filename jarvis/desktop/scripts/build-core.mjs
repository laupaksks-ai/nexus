// Congela el núcleo Python con PyInstaller en ../core/dist/jarvis-core (para el instalador).
// Usa el Python del entorno virtual del núcleo, o JARVIS_PYTHON si está definido.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const core = path.resolve(import.meta.dirname, "..", "..", "core");
const venv =
  process.platform === "win32" ? path.join(core, ".venv", "Scripts", "python.exe") : path.join(core, ".venv", "bin", "python");
const python = process.env.JARVIS_PYTHON || (existsSync(venv) ? venv : "python");

const run = (args) => {
  const r = spawnSync(python, args, { cwd: core, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run(["-m", "pip", "install", "--quiet", "pyinstaller>=6.10"]);
run(["-m", "PyInstaller", "--noconfirm", "packaging/jarvis-core.spec"]);
console.log(`Núcleo listo en ${path.join(core, "dist", "jarvis-core")}`);
