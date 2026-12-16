/**
 * Puente seguro entre la interfaz y el proceso principal (contextIsolation activo).
 * Sólo expone las operaciones necesarias; nada de Node.js llega al renderer.
 */
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("jarvis", {
  getConnection: (): Promise<{ baseUrl: string; token: string; status: string; error: string }> =>
    ipcRenderer.invoke("jarvis:connection"),
  restartCore: (): Promise<void> => ipcRenderer.invoke("jarvis:restart-core"),
  getAutostart: (): Promise<boolean> => ipcRenderer.invoke("jarvis:get-autostart"),
  setAutostart: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke("jarvis:set-autostart", enabled),
  getCloseToTray: (): Promise<boolean> => ipcRenderer.invoke("jarvis:get-close-to-tray"),
  setCloseToTray: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke("jarvis:set-close-to-tray", enabled),
  appVersion: (): Promise<string> => ipcRenderer.invoke("jarvis:version"),
  onCoreStatus: (cb: (status: string) => void): (() => void) => {
    const listener = (_: unknown, status: string) => cb(status);
    ipcRenderer.on("jarvis:core-status", listener);
    return () => ipcRenderer.removeListener("jarvis:core-status", listener);
  },
});
