// Acceso al proceso principal de Electron. En modo navegador (desarrollo de la
// interfaz con `npm run dev:web`) el bridge no existe y la conexión se toma de la URL.

export interface Connection {
  baseUrl: string;
  token: string;
  status: string;
  error: string;
}

export interface JarvisBridge {
  getConnection(): Promise<Connection>;
  restartCore(): Promise<void>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<boolean>;
  getCloseToTray(): Promise<boolean>;
  setCloseToTray(enabled: boolean): Promise<boolean>;
  appVersion(): Promise<string>;
  onCoreStatus(cb: (status: string) => void): () => void;
}

declare global {
  interface Window {
    jarvis?: JarvisBridge;
  }
}

export const bridge: JarvisBridge | undefined = typeof window !== "undefined" ? window.jarvis : undefined;

export async function resolveConnection(): Promise<Connection> {
  if (bridge) return bridge.getConnection();
  const params = new URLSearchParams(window.location.search);
  const port = params.get("port") ?? "8765";
  const token = params.get("token") ?? "";
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    token,
    status: token ? "ready" : "crashed",
    error: token ? "" : "Modo navegador: abre la interfaz con ?token=<JARVIS_SESSION_TOKEN>",
  };
}
