"""Acceso a Win32 mediante ctypes (sólo Windows).

Funciones pequeñas y explícitas: ventanas, teclado/mouse con ``SendInput``, volumen
y carpetas conocidas. Este módulo sólo se importa en Windows; la lógica de decisión
(qué se permite) vive en las herramientas y la política, no acá.
"""

from __future__ import annotations

import ctypes
import time
import uuid
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
shell32 = ctypes.WinDLL("shell32", use_last_error=True)
ole32 = ctypes.WinDLL("ole32", use_last_error=True)
dwmapi = ctypes.WinDLL("dwmapi")

# Coordenadas reales en pantallas con escala (125 %, 150 %...): capturas, mouse y
# ventanas comparten el mismo sistema de píxeles.
try:
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # PER_MONITOR_AWARE_V2
except (AttributeError, OSError):
    try:
        ctypes.WinDLL("shcore").SetProcessDpiAwareness(2)
    except (AttributeError, OSError):
        pass

# ---------------------------------------------------------------- carpetas conocidas

KNOWN_FOLDERS = {
    "desktop": "{B4BFCC3A-DB2C-424C-B029-7FE99A87C641}",
    "documents": "{FDD39AD0-238F-46AF-ADB4-6C85480369C7}",
    "downloads": "{374DE290-123F-4565-9164-39C4925E467B}",
    "pictures": "{33E28130-4E1E-4676-835A-98395C3BC3BB}",
    "music": "{4BD8D571-6D19-48D3-BE97-422220080E43}",
    "videos": "{18989B1D-99B5-455B-841C-AB7C74E4DDFC}",
}


class GUID(ctypes.Structure):
    _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD), ("Data3", wintypes.WORD),
                ("Data4", ctypes.c_ubyte * 8)]

    @classmethod
    def from_str(cls, s: str) -> GUID:
        u = uuid.UUID(s)
        g = cls()
        g.Data1, g.Data2, g.Data3 = u.time_low, u.time_mid, u.time_hi_version
        g.Data4[:] = list(u.bytes[8:])
        return g


def known_folder(key: str) -> str | None:
    """Ruta real (respeta OneDrive y carpetas redirigidas)."""
    guid = GUID.from_str(KNOWN_FOLDERS[key])
    path = ctypes.c_wchar_p()
    if shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(path)) != 0:
        return None
    try:
        return path.value
    finally:
        ole32.CoTaskMemFree(path)


# ---------------------------------------------------------------- ventanas

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.EnumWindows.argtypes = [WNDENUMPROC, wintypes.LPARAM]
user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsZoomed.argtypes = [wintypes.HWND]
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.GetForegroundWindow.restype = wintypes.HWND
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
user32.GetWindow.restype = wintypes.HWND

SW_MINIMIZE, SW_MAXIMIZE, SW_RESTORE = 6, 3, 9
WM_CLOSE = 0x0010
GW_OWNER = 4
DWMWA_CLOAKED = 14


def _title(hwnd: int) -> str:
    n = user32.GetWindowTextLengthW(hwnd)
    if n <= 0:
        return ""
    buf = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(hwnd, buf, n + 1)
    return buf.value


def _cloaked(hwnd: int) -> bool:
    value = wintypes.DWORD()
    res = dwmapi.DwmGetWindowAttribute(wintypes.HWND(hwnd), DWMWA_CLOAKED, ctypes.byref(value), ctypes.sizeof(value))
    return res == 0 and value.value != 0


def window_pid(hwnd: int) -> int:
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def list_windows() -> list[dict]:
    """Ventanas de aplicación visibles (las que aparecen en la barra de tareas)."""
    out: list[dict] = []
    foreground = user32.GetForegroundWindow()

    def callback(hwnd, _):
        if not user32.IsWindowVisible(hwnd) or user32.GetWindow(hwnd, GW_OWNER) or _cloaked(hwnd):
            return True
        title = _title(hwnd)
        if title and title not in ("Program Manager",):
            out.append({
                "hwnd": int(hwnd), "title": title, "pid": window_pid(hwnd),
                "minimized": bool(user32.IsIconic(hwnd)), "maximized": bool(user32.IsZoomed(hwnd)),
                "foreground": hwnd == foreground,
            })
        return True

    user32.EnumWindows(WNDENUMPROC(callback), 0)
    return out


def foreground_window() -> dict | None:
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return None
    return {"hwnd": int(hwnd), "title": _title(hwnd), "pid": window_pid(hwnd)}


def focus_window(hwnd: int) -> bool:
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    # Windows sólo cede el foco si el proceso recibió una entrada reciente: un Alt sintético lo habilita.
    _key(0x12, down=True)
    _key(0x12, down=False)
    ok = bool(user32.SetForegroundWindow(hwnd))
    time.sleep(0.05)
    return ok


class RECT(ctypes.Structure):
    _fields_ = [("left", wintypes.LONG), ("top", wintypes.LONG), ("right", wintypes.LONG), ("bottom", wintypes.LONG)]


DWMWA_EXTENDED_FRAME_BOUNDS = 9


def window_rect(hwnd: int) -> tuple[int, int, int, int]:
    """Rectángulo visible de la ventana (sin la sombra): izquierda, arriba, ancho, alto."""
    r = RECT()
    if dwmapi.DwmGetWindowAttribute(wintypes.HWND(hwnd), DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(r),
                                    ctypes.sizeof(r)) != 0:
        user32.GetWindowRect(wintypes.HWND(hwnd), ctypes.byref(r))
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def window_action(hwnd: int, action: str) -> bool:
    if action == "close":
        return bool(user32.PostMessageW(hwnd, WM_CLOSE, 0, 0))
    cmd = {"minimize": SW_MINIMIZE, "maximize": SW_MAXIMIZE, "restore": SW_RESTORE}[action]
    user32.ShowWindow(hwnd, cmd)
    return True


# ---------------------------------------------------------------- entrada (SendInput)

INPUT_MOUSE, INPUT_KEYBOARD = 0, 1
KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE = 0x1, 0x2, 0x4
MOUSEEVENTF_MOVE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_VIRTUALDESK = 0x1, 0x8000, 0x4000
MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP = 0x2, 0x4
MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP = 0x8, 0x10
MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP = 0x20, 0x40
MOUSEEVENTF_WHEEL = 0x800
EXTENDED = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B, 0x5C, 0x5D, 0x6F, 0x90}

ULONG_PTR = ctypes.c_size_t


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD), ("wParamH", wintypes.WORD)]


class _INPUTUNION(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]


user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SendInput.restype = wintypes.UINT
user32.GetSystemMetrics.argtypes = [ctypes.c_int]


def _send(inputs: list[INPUT]) -> None:
    arr = (INPUT * len(inputs))(*inputs)
    sent = user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT))
    if sent != len(inputs):
        raise OSError(ctypes.get_last_error(), "SendInput fue bloqueado (¿ventana con privilegios elevados?)")


def _kb(vk: int = 0, scan: int = 0, flags: int = 0) -> INPUT:
    return INPUT(type=INPUT_KEYBOARD, u=_INPUTUNION(ki=KEYBDINPUT(vk, scan, flags, 0, 0)))


def _key(vk: int, down: bool) -> None:
    flags = (0 if down else KEYEVENTF_KEYUP) | (KEYEVENTF_EXTENDEDKEY if vk in EXTENDED else 0)
    _send([_kb(vk, 0, flags)])


def send_combo(codes: list[int]) -> None:
    downs = [_kb(c, 0, KEYEVENTF_EXTENDEDKEY if c in EXTENDED else 0) for c in codes]
    ups = [_kb(c, 0, KEYEVENTF_KEYUP | (KEYEVENTF_EXTENDEDKEY if c in EXTENDED else 0)) for c in reversed(codes)]
    _send(downs + ups)


def type_text(text: str, delay_s: float = 0.004) -> None:
    """Escribe texto Unicode (tildes, ñ, emojis) sin depender de la distribución del teclado."""
    for ch in text:
        if ch == "\n":
            send_combo([0x0D])
        else:
            data = ch.encode("utf-16-le")
            units = [int.from_bytes(data[i:i + 2], "little") for i in range(0, len(data), 2)]
            _send([_kb(0, u, KEYEVENTF_UNICODE) for u in units]
                  + [_kb(0, u, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP) for u in units])
        if delay_s:
            time.sleep(delay_s)


def screen_size() -> tuple[int, int, int, int]:
    """Escritorio virtual (todas las pantallas): x, y, ancho, alto."""
    return (user32.GetSystemMetrics(76), user32.GetSystemMetrics(77),
            user32.GetSystemMetrics(78), user32.GetSystemMetrics(79))


def _move_input(x: int, y: int) -> INPUT:
    vx, vy, vw, vh = screen_size()
    nx = int((x - vx) * 65535 / max(vw - 1, 1))
    ny = int((y - vy) * 65535 / max(vh - 1, 1))
    flags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
    return INPUT(type=INPUT_MOUSE, u=_INPUTUNION(mi=MOUSEINPUT(nx, ny, 0, flags, 0, 0)))


def _mouse(flags: int, data: int = 0) -> INPUT:
    return INPUT(type=INPUT_MOUSE, u=_INPUTUNION(mi=MOUSEINPUT(0, 0, data & 0xFFFFFFFF, flags, 0, 0)))


def mouse_move(x: int, y: int) -> None:
    _send([_move_input(x, y)])


def mouse_click(x: int | None, y: int | None, button: str = "left", clicks: int = 1) -> None:
    down, up = {"left": (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                "right": (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
                "middle": (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP)}[button]
    if x is not None and y is not None:
        mouse_move(x, y)
        time.sleep(0.03)
    for _ in range(clicks):
        _send([_mouse(down), _mouse(up)])
        time.sleep(0.06)


def mouse_scroll(amount: int) -> None:
    """Positivo = arriba. Una unidad = una muesca de la rueda (120)."""
    _send([_mouse(MOUSEEVENTF_WHEEL, amount * 120)])


# ---------------------------------------------------------------- volumen


def _endpoint_volume():
    """Interfaz IAudioEndpointVolume vía pycaw (opcional)."""
    from comtypes import CLSCTX_ALL  # type: ignore[import-not-found]
    from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume  # type: ignore[import-not-found]

    speakers = AudioUtilities.GetSpeakers()
    iface = speakers.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return ctypes.cast(iface, ctypes.POINTER(IAudioEndpointVolume))


def get_volume() -> dict | None:
    try:
        ep = _endpoint_volume()
    except Exception:
        return None
    return {"percent": round(ep.GetMasterVolumeLevelScalar() * 100), "muted": bool(ep.GetMute())}


def set_volume(percent: int | None = None, mute: bool | None = None) -> dict:
    try:
        ep = _endpoint_volume()
    except Exception:
        ep = None
    if ep is not None:
        if percent is not None:
            ep.SetMasterVolumeLevelScalar(max(0, min(100, percent)) / 100, None)
        if mute is not None:
            ep.SetMute(int(mute), None)
        return {"percent": round(ep.GetMasterVolumeLevelScalar() * 100), "muted": bool(ep.GetMute()), "exact": True}
    # Sin pycaw: teclas multimedia (cada pulsación cambia 2 %).
    if percent is not None:
        for _ in range(50):
            send_combo([0xAE])
        for _ in range(round(percent / 2)):
            send_combo([0xAF])
    if mute is not None:
        send_combo([0xAD])  # alterna: sin pycaw no se puede leer el estado
    return {"percent": percent, "muted": mute, "exact": False}
