"""Agente Vision — capturas de pantalla e imágenes, analizadas por Claude.

* Las capturas son **bajo demanda**: nada corre en segundo plano.
* Por defecto ``capture_screen`` y ``capture_window`` están en la lista "pedir permiso
  siempre": cada captura se autoriza (configurable).
* Lo que JARVIS ve se muestra en la conversación como miniatura (``preview``).
* No se guardan archivos: la imagen sólo viaja a Claude y queda dentro de su
  conversación (se borra con ella).

El resultado incluye cómo convertir coordenadas de la imagen a la pantalla, para que
el agente Computer pueda hacer clic en lo que vio.
"""

from __future__ import annotations

import base64
import io
import json
from typing import Any

from ..platform import desktop_api, normalize
from ..security.paths import PathDenied, PathGuard
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult

PREVIEW_WIDTH = 480
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff"}
MAX_IMAGE_BYTES = 30 * 1024 * 1024


def encode_image(img: Any, max_width: int, quality: int = 80) -> dict[str, Any]:
    """Redimensiona (sin agrandar) y codifica en JPEG. Devuelve base64, tamaños, escala y miniatura."""
    from PIL import Image

    if img.mode not in ("RGB", "L"):
        background = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode in ("RGBA", "LA", "P"):
            rgba = img.convert("RGBA")
            background.paste(rgba, mask=rgba.split()[-1])
            img = background
        else:
            img = img.convert("RGB")
    ow, oh = img.size
    scale = 1.0
    work = img
    if ow > max_width:
        scale = ow / max_width
        work = img.resize((max_width, max(1, round(oh / scale))), Image.LANCZOS)
    buf = io.BytesIO()
    work.save(buf, "JPEG", quality=quality, optimize=True)
    thumb = work.copy()
    thumb.thumbnail((PREVIEW_WIDTH, PREVIEW_WIDTH * 2))
    tbuf = io.BytesIO()
    thumb.save(tbuf, "JPEG", quality=70)
    return {
        "data": base64.b64encode(buf.getvalue()).decode(),
        "original_size": [ow, oh],
        "image_size": list(work.size),
        "scale": round(scale, 4),
        "bytes": buf.tell(),
        "preview": "data:image/jpeg;base64," + base64.b64encode(tbuf.getvalue()).decode(),
    }


def _result(enc: dict[str, Any], info: dict[str, Any], summary: str) -> ToolResult:
    meta = {**info, "original_size": enc["original_size"], "image_size": enc["image_size"], "scale": enc["scale"]}
    if "offset" in info:
        meta["click_mapping"] = (
            "Para hacer clic en un punto (x, y) de esta imagen: "
            f"x_pantalla = {info['offset'][0]} + x × {enc['scale']}, y_pantalla = {info['offset'][1]} + y × {enc['scale']}"
        )
    return ToolResult(True, json.dumps(meta, ensure_ascii=False), summary,
                      images=[{"media_type": "image/jpeg", "data": enc["data"]}], preview=enc["preview"])


def grab(region: dict[str, int] | None = None, monitor: int = 1) -> tuple[Any, dict[str, Any]]:
    """Captura con mss. ``monitor``: 0 = todas las pantallas, 1 = principal, 2... = otras."""
    import mss
    from PIL import Image

    factory = getattr(mss, "MSS", None) or mss.mss
    with factory() as sct:
        monitors = sct.monitors
        if region is None:
            if monitor >= len(monitors):
                raise ValueError(f"No existe la pantalla {monitor}; hay {len(monitors) - 1}")
            region = monitors[monitor]
        shot = sct.grab(region)
        img = Image.frombytes("RGB", shot.size, shot.rgb)
        return img, {"offset": [region["left"], region["top"]], "screens": len(monitors) - 1}


def register(registry: ToolRegistry, services: Services, *, grabber=None) -> None:
    win = desktop_api()

    def capture(*args: Any) -> tuple[Any, dict[str, Any]]:
        return (grabber or grab)(*args)  # resuelto en cada llamada (pruebas)

    def max_width() -> int:
        return int(services.settings.load().vision.get("max_width", 1568))

    def capture_screen(args: dict[str, Any]) -> ToolResult:
        try:
            img, info = capture(None, args.get("screen", 1))
        except ValueError as exc:
            return ToolResult.error(str(exc))
        except Exception as exc:  # sin pantalla, sesión bloqueada...
            return ToolResult.error(f"No se pudo capturar la pantalla: {exc}")
        enc = encode_image(img, max_width())
        return _result(enc, {"source": "screen", "screen": args.get("screen", 1), **info},
                       f"Captura {enc['original_size'][0]}×{enc['original_size'][1]}")

    def analyze_image_file(args: dict[str, Any]) -> ToolResult:
        cfg = services.config
        guard = PathGuard(services.settings.load().allowed_roots, [cfg.config_dir, cfg.data_dir] if cfg else [])
        try:
            path = guard.check(args["path"])
        except PathDenied as exc:
            return ToolResult.error(str(exc))
        if path.suffix.lower() not in IMAGE_EXTS:
            return ToolResult.error(f"Formato no admitido ({path.suffix}). Admite: {', '.join(sorted(IMAGE_EXTS))}")
        if not path.is_file():
            return ToolResult.error(f"No existe: {path}")
        if path.stat().st_size > MAX_IMAGE_BYTES:
            return ToolResult.error("La imagen supera 30 MB")
        from PIL import Image, UnidentifiedImageError

        try:
            with Image.open(path) as img:
                img.load()
                enc = encode_image(img, max_width())
        except (UnidentifiedImageError, OSError) as exc:
            return ToolResult.error(f"No se pudo abrir la imagen: {exc}")
        return _result(enc, {"source": "file", "path": str(path)}, f"{path.name} ({enc['original_size'][0]}×{enc['original_size'][1]})")

    def assess_file(args: dict[str, Any]) -> tuple[Risk, str | None]:
        cfg = services.config
        try:
            PathGuard(services.settings.load().allowed_roots, [cfg.config_dir, cfg.data_dir] if cfg else []).check(
                args.get("path", ""))
        except PathDenied as exc:
            return Risk.FORBIDDEN, str(exc)
        return Risk.READ, None

    def obj(props: dict[str, Any], required: tuple[str, ...] = ()) -> dict[str, Any]:
        return {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}

    tools = [
        Tool("capture_screen", "vision",
             "Toma una captura de la pantalla para ver qué hay (ventanas, errores, botones, texto). Úsala cuando el "
             "usuario pregunte por algo visible o necesites ubicar dónde hacer clic. 'screen': 1 principal, 2… "
             "otras, 0 todas juntas.",
             obj({"screen": {"type": "integer", "minimum": 0, "maximum": 8}}),
             Risk.READ, capture_screen, describe=lambda a: "Capturar la pantalla " + (
                 "completa (todas)" if a.get("screen") == 0 else f"{a.get('screen', 1)}") + " y enviarla a Claude"),
        Tool("analyze_image_file", "vision",
             "Abre una imagen guardada (png, jpg, webp…) dentro de las carpetas permitidas para analizarla.",
             obj({"path": {"type": "string", "minLength": 1, "maxLength": 1000}}, ("path",)),
             Risk.READ, analyze_image_file, assess=assess_file),
    ]

    if win is not None:
        def capture_window(args: dict[str, Any]) -> ToolResult:
            wins = win.list_windows()
            q = normalize(args.get("title", ""))
            target = None
            if q:
                target = next((w for w in wins if q in normalize(w["title"])), None)
            else:
                target = next((w for w in wins if w["foreground"]), None)
            if target is None:
                return ToolResult.error("No encontré esa ventana. Usa list_windows para ver las abiertas.")
            if target["minimized"]:
                return ToolResult.error("La ventana está minimizada; tráela al frente antes de capturarla.")
            left, top, width, height = win.window_rect(target["hwnd"])
            if width <= 0 or height <= 0:
                return ToolResult.error("La ventana no tiene un tamaño visible")
            try:
                img, info = capture({"left": left, "top": top, "width": width, "height": height})
            except Exception as exc:
                return ToolResult.error(f"No se pudo capturar la ventana: {exc}")
            enc = encode_image(img, max_width())
            return _result(enc, {"source": "window", "window": target["title"], **info},
                           f"Ventana «{target['title'][:50]}»")

        tools.append(Tool(
            "capture_window", "vision",
            "Captura sólo una ventana (por parte de su título; sin título, la ventana activa). Menos ruido y "
            "más detalle que la pantalla completa.",
            obj({"title": {"type": "string", "maxLength": 200}}),
            Risk.READ, capture_window,
            describe=lambda a: f"Capturar la ventana «{a.get('title') or 'activa'}» y enviarla a Claude"))

    for tool in tools:
        registry.register(tool)
