"""Nombres de teclas → códigos virtuales de Windows (lógica pura, probada en todo SO).

Acepta combinaciones como ``"ctrl+shift+esc"``, ``"win+d"``, ``"alt+tab"`` o
``"enter"``, en inglés y en español.
"""

from __future__ import annotations

import unicodedata

MODIFIERS = {
    "ctrl": 0x11, "control": 0x11,
    "shift": 0x10, "mayus": 0x10, "mayús": 0x10,
    "alt": 0x12,
    "win": 0x5B, "windows": 0x5B, "super": 0x5B, "cmd": 0x5B,
}

NAMED = {
    "enter": 0x0D, "return": 0x0D, "intro": 0x0D, "entrar": 0x0D,
    "esc": 0x1B, "escape": 0x1B,
    "tab": 0x09, "tabulador": 0x09,
    "space": 0x20, "espacio": 0x20,
    "backspace": 0x08, "retroceso": 0x08,
    "delete": 0x2E, "del": 0x2E, "supr": 0x2E, "suprimir": 0x2E,
    "insert": 0x2D, "ins": 0x2D,
    "home": 0x24, "inicio": 0x24, "end": 0x23, "fin": 0x23,
    "pageup": 0x21, "repag": 0x21, "pagedown": 0x22, "avpag": 0x22,
    "up": 0x26, "arriba": 0x26, "down": 0x28, "abajo": 0x28,
    "left": 0x25, "izquierda": 0x25, "right": 0x27, "derecha": 0x27,
    "capslock": 0x14, "printscreen": 0x2C, "impr": 0x2C,
    "menu": 0x5D, "apps": 0x5D,
    "volumeup": 0xAF, "volumedown": 0xAE, "volumemute": 0xAD,
    "mediaplaypause": 0xB3, "playpause": 0xB3, "medianext": 0xB0, "mediaprev": 0xB1, "mediastop": 0xB2,
}
for _i in range(1, 25):
    NAMED[f"f{_i}"] = 0x6F + _i  # F1 = 0x70

# Teclas que pueden enviar, confirmar o publicar algo en la ventana activa.
SUBMIT_KEYS = {0x0D}


def _norm(name: str) -> str:
    name = unicodedata.normalize("NFKD", name.strip().lower())
    return "".join(c for c in name if not unicodedata.combining(c)).replace(" ", "").replace("_", "")


class KeyComboError(ValueError):
    pass


def key_code(name: str) -> int:
    raw = name.strip().lower()
    n = _norm(name)
    if raw in MODIFIERS or n in MODIFIERS:
        return MODIFIERS.get(raw) or MODIFIERS[n]
    if n in NAMED:
        return NAMED[n]
    if len(n) == 1:
        c = n.upper()
        if "A" <= c <= "Z" or "0" <= c <= "9":
            return ord(c)
    raise KeyComboError(f"Tecla desconocida: {name!r}")


def parse_combo(combo: str) -> list[int]:
    """``"ctrl+shift+s"`` → ``[0x11, 0x10, 0x53]`` (modificadores primero, en orden)."""
    parts = [p for p in combo.replace(" + ", "+").split("+")]
    if not parts or any(not p.strip() for p in parts):
        raise KeyComboError(f"Combinación inválida: {combo!r}")
    codes = [key_code(p) for p in parts]
    mods = [c for c in codes if c in MODIFIERS.values()]
    rest = [c for c in codes if c not in MODIFIERS.values()]
    if len(rest) > 1:
        raise KeyComboError(f"Sólo una tecla principal por combinación: {combo!r}")
    if not rest and not mods:
        raise KeyComboError(f"Combinación vacía: {combo!r}")
    return mods + rest


def is_submit(codes: list[int]) -> bool:
    """¿La combinación podría enviar/confirmar algo? (Enter solo, ctrl+enter...)."""
    return any(c in SUBMIT_KEYS for c in codes)
