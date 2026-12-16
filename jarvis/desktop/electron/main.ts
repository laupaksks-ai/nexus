/**
 * Proceso principal de J.A.R.V.I.S.
 *
 * - Instancia única: abrir JARVIS otra vez enfoca la ventana existente.
 * - Arranca y supervisa el núcleo Python.
 * - Bandeja del sistema: cerrar la ventana la oculta (configurable); "Salir" cierra todo.
 * - Inicio automático con Windows (app.setLoginItemSettings).
 * - Seguridad: contextIsolation, sandbox, sin nodeIntegration, navegación bloqueada,
 *   enlaces externos al navegador del sistema.
 */
import { app, BrowserWindow, ipcMain, Menu, nativeImage, session, shell, Tray } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CoreProcess, resolveCoreLaunch } from "./core-process";

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const PORT = Number(process.env.JARVIS_PORT || 8765);
const START_HIDDEN = process.argv.includes("--hidden");

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

// ---------------------------------------------------------------- preferencias de la app

interface DesktopPrefs {
  closeToTray: boolean;
}

const prefsPath = () => path.join(app.getPath("userData"), "desktop-prefs.json");

function loadPrefs(): DesktopPrefs {
  try {
    return { closeToTray: true, ...JSON.parse(readFileSync(prefsPath(), "utf8")) };
  } catch {
    return { closeToTray: true };
  }
}

function savePrefs(prefs: DesktopPrefs): void {
  writeFileSync(prefsPath(), JSON.stringify(prefs, null, 2));
}

let prefs: DesktopPrefs;

// ---------------------------------------------------------------- núcleo

const core = new CoreProcess(resolveCoreLaunch(app.getAppPath(), process.resourcesPath, app.isPackaged), PORT);
core.on("status", (status: string) => {
  mainWindow?.webContents.send("jarvis:core-status", status);
  updateTrayTooltip();
});

// ---------------------------------------------------------------- ventana

function iconPath(): string {
  const candidates = [
    path.join(process.resourcesPath ?? "", "assets", "icon.png"),
    path.join(app.getAppPath(), "assets", "icon.png"),
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[1];
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: "#02050a",
    title: "J.A.R.V.I.S.",
    icon: iconPath(),
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#02050a", symbolColor: "#8fdcff", height: 36 },
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (!START_HIDDEN) mainWindow?.show();
  });

  // Ninguna navegación fuera de la interfaz; los enlaces https se abren en el navegador.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!(DEV_URL && url.startsWith(DEV_URL))) event.preventDefault();
  });

  mainWindow.on("close", (event) => {
    if (!quitting && prefs.closeToTray && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (DEV_URL) void mainWindow.loadURL(DEV_URL);
  else void mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

function showWindow(): void {
  if (!mainWindow) createWindow();
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
}

// ---------------------------------------------------------------- permisos

/** La interfaz propia (archivo empaquetado o servidor de desarrollo). */
function isOwnPage(url: string): boolean {
  if (url.startsWith("file://")) return true;
  try {
    return !!DEV_URL && new URL(url).origin === new URL(DEV_URL).origin;
  } catch {
    return false;
  }
}

/**
 * Electron concede todos los permisos por defecto. Aquí solo se permite el micrófono
 * (nunca la cámara ni la pantalla) y solo a la interfaz de JARVIS; lo demás se rechaza.
 */
function restrictPermissions(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const types = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
    const audioOnly = permission === "media" && types.length > 0 && types.every((t) => t === "audio");
    callback(audioOnly && isOwnPage(wc.getURL()));
  });
  ses.setPermissionCheckHandler((_wc, permission, origin, details) => {
    if (permission !== "media") return false;
    return details.mediaType !== "video" && isOwnPage(origin || details.requestingUrl || "");
  });
  ses.setDisplayMediaRequestHandler((_req, callback) => callback({}));
}

// ---------------------------------------------------------------- bandeja

function updateTrayTooltip(): void {
  const labels: Record<string, string> = {
    starting: "iniciando núcleo…",
    ready: "en línea",
    crashed: "núcleo detenido",
    stopped: "núcleo apagado",
  };
  tray?.setToolTip(`J.A.R.V.I.S. — ${labels[core.status] ?? core.status}`);
}

function createTray(): void {
  const image = nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Mostrar J.A.R.V.I.S.", click: showWindow },
      { label: "Reiniciar núcleo", click: () => void core.restart() },
      { type: "separator" },
      {
        label: "Salir",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", showWindow);
  updateTrayTooltip();
}

// ---------------------------------------------------------------- IPC

function registerIpc(): void {
  ipcMain.handle("jarvis:connection", () => ({
    baseUrl: core.baseUrl,
    token: core.token,
    status: core.status,
    error: core.lastError,
  }));
  ipcMain.handle("jarvis:restart-core", () => core.restart());
  ipcMain.handle("jarvis:version", () => app.getVersion());
  ipcMain.handle("jarvis:get-autostart", () => app.getLoginItemSettings().openAtLogin);
  ipcMain.handle("jarvis:set-autostart", (_e, enabled: unknown) => {
    app.setLoginItemSettings({ openAtLogin: enabled === true, args: ["--hidden"] });
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle("jarvis:get-close-to-tray", () => prefs.closeToTray);
  ipcMain.handle("jarvis:set-close-to-tray", (_e, enabled: unknown) => {
    prefs = { ...prefs, closeToTray: enabled === true };
    savePrefs(prefs);
    return prefs.closeToTray;
  });
}

// ---------------------------------------------------------------- ciclo de vida

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.setAppUserModelId("com.jarvis.desktop");

  app.whenReady().then(() => {
    prefs = loadPrefs();
    restrictPermissions();
    registerIpc();
    createTray();
    createWindow();
    void core.start();
  });

  app.on("activate", showWindow);
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("will-quit", (event) => {
    if (core.status !== "stopped") {
      event.preventDefault();
      void core.stop().then(() => app.quit());
    }
  });
  app.on("window-all-closed", () => {
    if (!tray) app.quit();
  });
}
