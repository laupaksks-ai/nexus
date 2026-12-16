"""Motor de políticas: decide si una herramienta se ejecuta, se confirma o se bloquea.

Reglas (ver ``docs/SECURITY.md``):

* Nivel 1 (consulta): sólo herramientas ``read``.
* Nivel 2 (asistencia): ``read`` libre; ``action`` libre sólo si está en la lista
  permitida, si no requiere confirmación; ``sensitive`` siempre confirma.
* Nivel 3 (autonomía controlada): ``read`` y ``action`` libres; ``sensitive`` confirma.
* ``forbidden`` y la lista bloqueada se rechazan siempre.
* Agentes deshabilitados: sus herramientas no se ofrecen ni se ejecutan.
* Lista de confirmación: herramientas que piden permiso siempre (p. ej. capturas de
  pantalla), aunque sean de lectura.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from ..storage.repos import RuntimeSettings
from ..tools.base import Risk, Tool


class Decision(str, Enum):
    ALLOW = "allowed"
    CONFIRM = "confirm"
    DENY = "denied"  # no permitido por el nivel o agente deshabilitado
    BLOCK = "blocked"  # prohibido o en la lista bloqueada


@dataclass(frozen=True)
class PolicyResult:
    decision: Decision
    risk: Risk
    reason: str


LEVEL_NAMES = {1: "Consulta", 2: "Asistencia", 3: "Autonomía controlada"}


class Policy:
    def __init__(self, settings: RuntimeSettings) -> None:
        self.settings = settings

    def agent_enabled(self, agent: str) -> bool:
        return self.settings.agents_enabled.get(agent, False)

    def offered(self, tool: Tool) -> bool:
        """¿Se presenta la herramienta a Claude en este turno?"""
        if not self.agent_enabled(tool.agent) or tool.name in self.settings.blocklist:
            return False
        if tool.risk == Risk.FORBIDDEN:
            return False
        if self.settings.autonomy_level == 1:
            return tool.risk == Risk.READ
        return True

    def evaluate(self, tool: Tool, args: dict[str, Any]) -> PolicyResult:
        level = self.settings.autonomy_level
        risk, why = tool.effective_risk(args)
        detail = f" ({why})" if why else ""

        if tool.name in self.settings.blocklist:
            return PolicyResult(Decision.BLOCK, risk, "La herramienta está en la lista bloqueada")
        if risk == Risk.FORBIDDEN:
            return PolicyResult(Decision.BLOCK, risk, f"Acción prohibida{detail}")
        if not self.agent_enabled(tool.agent):
            return PolicyResult(Decision.DENY, risk, f"El agente {tool.agent} está deshabilitado")

        if tool.name in self.settings.confirmlist and risk != Risk.SENSITIVE and (risk == Risk.READ or level > 1):
            return PolicyResult(Decision.CONFIRM, risk, f"Configuraste esta herramienta para pedir permiso siempre{detail}")
        if risk == Risk.READ:
            return PolicyResult(Decision.ALLOW, risk, "Consulta de sólo lectura")
        if level == 1:
            return PolicyResult(Decision.DENY, risk, "El nivel 1 (Consulta) no permite acciones")
        if risk == Risk.SENSITIVE:
            return PolicyResult(Decision.CONFIRM, risk, f"Acción sensible: requiere tu autorización{detail}")
        # risk == ACTION
        if level == 3:
            return PolicyResult(Decision.ALLOW, risk, "Acción segura permitida en nivel 3")
        if tool.name in self.settings.allowlist:
            return PolicyResult(Decision.ALLOW, risk, "Acción en la lista permitida")
        return PolicyResult(Decision.CONFIRM, risk, f"Acción: requiere tu confirmación en nivel 2{detail}")
