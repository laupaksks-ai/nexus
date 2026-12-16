"""Detección de secretos: JARVIS no guarda contraseñas, claves ni tarjetas.

Se aplica a todo lo que se va a persistir por pedido del modelo o del usuario
(memoria, notas de negocio, tareas). Prefiere falsos positivos a guardar un secreto.
"""

from __future__ import annotations

import re

_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "una clave privada"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{16,}"), "una clave de API"),
    (re.compile(r"\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}"), "un token de GitHub"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "una clave de AWS"),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"), "una clave de Google"),
    (re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{10,}"), "un token de Slack"),
    (re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}"), "un token JWT"),
]

# "contraseña es X", "pin: 1234", "clave del banco = abc1": palabra clave + valor. Sin
# separador explícito sólo cuenta si el valor tiene dígitos o símbolos (evita marcar
# frases como "le pidan su contraseña sólo en persona").
_KEYWORD_VALUE = re.compile(
    r"\b(contrase[ñn]a|password|passwd|pwd|passcode|clave|pin|cvv|cvc|c[óo]digo\s+de\s+seguridad|token)\b"
    # "la contraseña del wifi es X": hasta 3 palabras entre la palabra clave y el separador
    r"(?:(?:\s+\w+){0,3}?\s*(?P<sep>\bes\b|=|:|->)\s*|\s+)"
    r"[\"'«]?(?P<value>[^\s\"'»]{3,})",
    re.IGNORECASE,
)

_CARD = re.compile(r"\b(?:\d[ -]?){13,19}\b")


def _luhn(digits: str) -> bool:
    total, parity = 0, len(digits) % 2
    for i, ch in enumerate(digits):
        d = int(ch)
        if i % 2 == parity:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def find_secret(text: str) -> str | None:
    """Devuelve qué tipo de secreto parece contener el texto, o ``None``."""
    for pattern, label in _PATTERNS:
        if pattern.search(text):
            return label
    for match in _KEYWORD_VALUE.finditer(text):
        if match.group("sep") or re.search(r"\d|[^\w\s]", match.group("value")):
            return "una contraseña o código"
    for match in _CARD.finditer(text):
        digits = re.sub(r"\D", "", match.group())
        if 13 <= len(digits) <= 19 and _luhn(digits):
            return "un número de tarjeta"
    return None


class SecretRejected(ValueError):
    def __init__(self, label: str) -> None:
        super().__init__(f"No guardo secretos: el texto parece contener {label}.")
        self.label = label


def ensure_no_secret(*texts: str | None) -> None:
    for text in texts:
        if text:
            label = find_secret(text)
            if label:
                raise SecretRejected(label)
