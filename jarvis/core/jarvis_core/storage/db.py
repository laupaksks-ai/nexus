"""Conexión SQLite y migraciones versionadas.

Una sola conexión por proceso (el núcleo es de un único usuario) con modo WAL. Las
migraciones se aplican en orden y quedan registradas en ``PRAGMA user_version``.
Las fases siguientes agregan migraciones al final de :data:`MIGRATIONS`.
"""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

MIGRATIONS: list[str] = [
    # 1 — Fase 3: conversaciones, auditoría, consumo, ajustes
    """
    CREATE TABLE conversations (
        id          TEXT PRIMARY KEY,
        title       TEXT NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
    );
    CREATE TABLE messages (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content_json    TEXT NOT NULL,   -- bloques completos para reenviar a la API
        display_text    TEXT,            -- texto visible (NULL si sólo hay herramientas)
        created_at      TEXT NOT NULL
    );
    CREATE INDEX idx_messages_conversation ON messages(conversation_id, id);

    CREATE TABLE audit_log (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at      TEXT NOT NULL,
        conversation_id TEXT,
        event           TEXT NOT NULL,   -- tool_call | stop | settings_changed | ...
        tool            TEXT,
        agent           TEXT,
        input_json      TEXT,
        decision        TEXT,            -- allowed | confirmed | denied | blocked
        reason          TEXT,
        ok              INTEGER,
        result_summary  TEXT
    );
    CREATE INDEX idx_audit_created ON audit_log(created_at);

    CREATE TABLE api_usage (
        id                          INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at                  TEXT NOT NULL,
        conversation_id             TEXT,
        model                       TEXT NOT NULL,
        input_tokens                INTEGER NOT NULL DEFAULT 0,
        output_tokens               INTEGER NOT NULL DEFAULT 0,
        cache_read_input_tokens     INTEGER NOT NULL DEFAULT 0,
        cache_creation_input_tokens INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """,
    # 2 — Fase 5: memoria (FTS5 + vectores), proyectos y tareas
    """
    CREATE TABLE projects (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
        path        TEXT,
        description TEXT NOT NULL DEFAULT '',
        status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
    );

    CREATE TABLE memories (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        category    TEXT NOT NULL,
        content     TEXT NOT NULL,
        tags        TEXT NOT NULL DEFAULT '',
        importance  INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
        source      TEXT NOT NULL DEFAULT 'user',
        project_id  INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        embedding   BLOB,
        expires_at  TEXT,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        last_used_at TEXT
    );
    CREATE INDEX idx_memories_category ON memories(category);

    CREATE VIRTUAL TABLE memories_fts USING fts5(
        content, tags, content='memories', content_rowid='id',
        tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
        INSERT INTO memories_fts(rowid, content, tags) VALUES (new.id, new.content, new.tags);
    END;
    CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.id, old.content, old.tags);
    END;
    CREATE TRIGGER memories_au AFTER UPDATE OF content, tags ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.id, old.content, old.tags);
        INSERT INTO memories_fts(rowid, content, tags) VALUES (new.id, new.content, new.tags);
    END;

    CREATE TABLE tasks (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        title        TEXT NOT NULL,
        notes        TEXT NOT NULL DEFAULT '',
        due          TEXT,
        priority     INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
        done         INTEGER NOT NULL DEFAULT 0,
        project_id   INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        created_at   TEXT NOT NULL,
        completed_at TEXT
    );
    CREATE INDEX idx_tasks_open ON tasks(done, due);
    """,
    # 3 — Fase 9: automatizaciones
    """
    CREATE TABLE routines (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
        prompt      TEXT NOT NULL,
        schedule    TEXT NOT NULL,       -- JSON, ver automation/schedule.py
        enabled     INTEGER NOT NULL DEFAULT 1,
        notify      INTEGER NOT NULL DEFAULT 1,
        next_run_at TEXT,
        last_run_at TEXT,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
    );
    CREATE TABLE routine_runs (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        routine_id      INTEGER REFERENCES routines(id) ON DELETE CASCADE,
        trigger         TEXT NOT NULL,   -- schedule | manual
        status          TEXT NOT NULL,   -- running | done | error | cancelled | skipped
        conversation_id TEXT,
        summary         TEXT,
        started_at      TEXT NOT NULL,
        finished_at     TEXT
    );
    CREATE INDEX idx_routine_runs ON routine_runs(routine_id, id);
    """,
    # 4 — Fase 10: gestión empresarial (importes en centavos)
    """
    CREATE TABLE clients (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL,
        phone      TEXT NOT NULL DEFAULT '',
        email      TEXT NOT NULL DEFAULT '',
        notes      TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
    );
    CREATE INDEX idx_clients_name ON clients(name COLLATE NOCASE);

    CREATE TABLE products (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
        sku        TEXT NOT NULL DEFAULT '',
        stock      INTEGER NOT NULL DEFAULT 0,
        min_stock  INTEGER NOT NULL DEFAULT 0,
        cost_cents INTEGER,
        price_cents INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE stock_movements (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        delta      INTEGER NOT NULL,
        reason     TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
    );

    CREATE TABLE repairs (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id    INTEGER REFERENCES clients(id) ON DELETE SET NULL,
        device       TEXT NOT NULL,
        issue        TEXT NOT NULL,
        price_cents  INTEGER NOT NULL DEFAULT 0,
        status       TEXT NOT NULL DEFAULT 'received'
                     CHECK (status IN ('received', 'in_progress', 'ready', 'delivered', 'cancelled')),
        notes        TEXT NOT NULL DEFAULT '',
        received_at  TEXT NOT NULL,
        delivered_at TEXT
    );

    CREATE TABLE transactions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        kind         TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        currency     TEXT NOT NULL,
        category     TEXT NOT NULL DEFAULT '',
        description  TEXT NOT NULL,
        client_id    INTEGER REFERENCES clients(id) ON DELETE SET NULL,
        repair_id    INTEGER REFERENCES repairs(id) ON DELETE SET NULL,
        occurred_on  TEXT NOT NULL,      -- fecha local AAAA-MM-DD
        created_at   TEXT NOT NULL
    );
    CREATE INDEX idx_transactions_date ON transactions(occurred_on);
    """,
    # 5 — Fase 9: recordatorios de tareas con hora (aviso de Windows una sola vez)
    """
    ALTER TABLE tasks ADD COLUMN reminded_at TEXT;
    """,
]


def utcnow() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


class Database:
    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        self._conn.execute("PRAGMA foreign_keys = ON")
        if str(path) != ":memory:":
            self._conn.execute("PRAGMA journal_mode = WAL")
        self.migrate()

    def migrate(self) -> int:
        with self._lock:
            current = self._conn.execute("PRAGMA user_version").fetchone()[0]
            for version, script in enumerate(MIGRATIONS[current:], start=current + 1):
                # executescript admite triggers (BEGIN ... END) que un split por ';' rompería.
                try:
                    self._conn.executescript(f"BEGIN;\n{script}\nPRAGMA user_version = {version};\nCOMMIT;")
                except Exception:
                    if self._conn.in_transaction:
                        self._conn.execute("ROLLBACK")
                    raise
            return self._conn.execute("PRAGMA user_version").fetchone()[0]

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            self._conn.execute("BEGIN")
            try:
                yield self._conn
                self._conn.execute("COMMIT")
            except BaseException:
                self._conn.execute("ROLLBACK")
                raise

    def execute(self, sql: str, params: tuple | dict = ()) -> sqlite3.Cursor:
        with self._lock:
            return self._conn.execute(sql, params)

    def query(self, sql: str, params: tuple | dict = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._conn.execute(sql, params).fetchall()

    def close(self) -> None:
        with self._lock:
            self._conn.close()
