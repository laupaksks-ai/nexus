"""Servicios compartidos del núcleo.

Un único contenedor con la base de datos, los repositorios y los módulos (memoria,
automatizaciones, negocio...). Lo crean el servidor y las pruebas; las herramientas
lo reciben al registrarse, así no hay estado global.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .automation.store import RoutineStore
from .business.store import BusinessStore
from .config import Config
from .memory.store import MemoryStore
from .storage.db import Database
from .storage.repos import AuditRepo, ConversationRepo, SettingsRepo, UsageRepo
from .voice.stt import Transcriber


@dataclass
class Services:
    config: Config
    db: Database
    memory: MemoryStore
    conversations: ConversationRepo
    audit: AuditRepo
    usage: UsageRepo
    settings: SettingsRepo
    routines: RoutineStore
    business: BusinessStore
    stt: Transcriber
    # Módulos opcionales que se agregan en fases posteriores (automatización, negocio...).
    extra: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def create(cls, config: Config, db: Database | None = None, *, embedder: Any = "default") -> Services:
        db = db or Database(config.db_path)
        if embedder == "default":
            from .memory.embeddings import default_embedder

            embedder = default_embedder(str(config.data_dir / "models"))
        settings = SettingsRepo(db)
        return cls(
            config=config,
            db=db,
            memory=MemoryStore(db, embedder),
            conversations=ConversationRepo(db),
            audit=AuditRepo(db),
            usage=UsageRepo(db),
            settings=settings,
            routines=RoutineStore(db),
            business=BusinessStore(db, currency=lambda: settings.load().business.get("currency", "ARS")),
            stt=Transcriber(config.data_dir / "models"),
        )
