/**
 * Supervisa el proceso del núcleo Python (JARVIS CORE).
 *
 * - Genera un token aleatorio por lanzamiento y lo pasa por variable de entorno.
 * - Espera a que /api/health responda antes de declarar el núcleo listo.
 * - Reinicia el núcleo si termina inesperadamente (hasta MAX_RESTARTS seguidos).
 */
import { ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";

export type CoreStatus = "starting" | "ready" | "crashed" | "stopped";

const MAX_RESTARTS = 3;
const HEALTH_TIMEOUT_MS = 30_000;

export interface CoreLaunch {
  command: string;
  args: string[];
  cwd: string;
}

/** Determina cómo lanzar el núcleo: ejecutable empaquetado o Python de desarrollo. */
export function resolveCoreLaunch(appPath: string, resourcesPath: string, packaged: boolean): CoreLaunch {
  if (packaged) {
    // Fase 12: el instalador incluye el núcleo congelado con PyInstaller.
    const exe = path.join(resourcesPath, "core", process.platform === "win32" ? "jarvis-core.exe" : "jarvis-core");
    return { command: exe, args: [], cwd: path.dirname(exe) };
  }
  const coreDir = path.resolve(appPath, "..", "core");
  const venvPython =
    process.platform === "win32"
      ? path.join(coreDir, ".venv", "Scripts", "python.exe")
      : path.join(coreDir, ".venv", "bin", "python");
  const python = process.env.JARVIS_PYTHON || (existsSync(venvPython) ? venvPython : "python");
  return { command: python, args: ["-m", "jarvis_core"], cwd: coreDir };
}

export class CoreProcess extends EventEmitter {
  readonly token = randomBytes(32).toString("base64url");
  status: CoreStatus = "stopped";
  lastError = "";
  private child: ChildProcess | null = null;
  private restarts = 0;
  private stopping = false;

  constructor(
    private readonly launch: CoreLaunch,
    readonly port: number,
  ) {
    super();
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  private setStatus(status: CoreStatus): void {
    this.status = status;
    this.emit("status", status);
  }

  async start(): Promise<void> {
    this.stopping = false;
    this.setStatus("starting");
    const { command, args, cwd } = this.launch;
    const child = spawn(command, args, {
      cwd,
      env: {
        ...process.env,
        JARVIS_SESSION_TOKEN: this.token,
        JARVIS_PORT: String(this.port),
        JARVIS_PARENT_PID: String(process.pid),
        PYTHONIOENCODING: "utf-8",
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    const tail: string[] = [];
    const keep = (chunk: Buffer) => {
      tail.push(chunk.toString("utf8"));
      if (tail.length > 40) tail.shift();
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", (err) => {
      this.lastError = `No se pudo iniciar el núcleo (${command}): ${err.message}`;
    });
    child.on("exit", (code) => {
      this.child = null;
      if (this.stopping) {
        this.setStatus("stopped");
        return;
      }
      this.lastError = this.lastError || `El núcleo terminó (código ${code}). ${tail.join("").slice(-600)}`;
      this.setStatus("crashed");
      if (this.restarts < MAX_RESTARTS) {
        this.restarts += 1;
        setTimeout(() => void this.start(), 1000 * this.restarts);
      }
    });

    if (await this.waitHealthy()) {
      this.restarts = 0;
      this.lastError = "";
      this.setStatus("ready");
    } else if (this.child) {
      this.lastError = this.lastError || `El núcleo no respondió en ${HEALTH_TIMEOUT_MS / 1000} s.`;
      this.child.kill();
    }
  }

  private async waitHealthy(): Promise<boolean> {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (!this.child) return false;
      try {
        const res = await fetch(`${this.baseUrl}/api/health`);
        if (res.ok) return true;
      } catch {
        /* todavía arrancando */
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  }

  async restart(): Promise<void> {
    this.restarts = 0;
    this.lastError = "";
    await this.stop();
    await this.start();
  }

  stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    if (!child) {
      this.setStatus("stopped");
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      child.once("exit", () => resolve());
      child.kill();
      setTimeout(() => {
        if (this.child === child) child.kill("SIGKILL");
      }, 3000);
    });
  }
}
