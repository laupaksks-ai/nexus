"""Gestión empresarial: clientes, stock, reparaciones y movimientos de dinero.

Los importes se guardan como **centavos enteros** (nunca flotantes). Las fechas de
los movimientos son locales (``AAAA-MM-DD``). Los informes se calculan con SQL sobre
los datos reales: si no hay movimientos, el informe lo dice; no se completa nada.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from ..security.secrets_guard import ensure_no_secret
from ..storage.db import Database, utcnow

KINDS = ("income", "expense")
REPAIR_STATUSES = ("received", "in_progress", "ready", "delivered", "cancelled")
OPEN_REPAIRS = ("received", "in_progress", "ready")
MAX_CENTS = 10**13  # 100 mil millones: evita errores de tipeo absurdos
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class BusinessError(ValueError):
    pass


# ---------------------------------------------------------------- dinero


def to_cents(amount: Any) -> int:
    """Convierte un importe positivo a centavos.

    Acepta números o texto: ``"12500"``, ``"12.500,50"`` (es-AR), ``"12,500.50"`` y
    ``"$ 1.250"``. Con un solo tipo de separador, ``.`` o ``,`` seguido de exactamente 3
    dígitos se toma como separador de miles.
    """
    if isinstance(amount, bool):
        raise BusinessError("Importe inválido")
    if isinstance(amount, (int, float)):
        value = Decimal(str(amount))
    else:
        raw = re.sub(r"^\s*(?:[A-Z]{3}\s*)?\$?|\s+|(?:\s*[A-Z]{3})\s*$", "", str(amount or "").strip())
        text = raw.replace("$", "")
        if not text:
            raise BusinessError("Importe vacío")
        if not re.fullmatch(r"-?[\d.,]+", text):
            raise BusinessError(f"Importe inválido: {amount}")
        if "." in text and "," in text:
            dec = "." if text.rfind(".") > text.rfind(",") else ","
            text = text.replace("," if dec == "." else ".", "").replace(dec, ".")
        elif "," in text or "." in text:
            sep = "," if "," in text else "."
            parts = text.split(sep)
            if len(parts) > 2 or len(parts[-1]) == 3:
                text = "".join(parts)  # miles
            else:
                text = ".".join(parts)
        try:
            value = Decimal(text)
        except InvalidOperation as exc:
            raise BusinessError(f"Importe inválido: {amount}") from exc
    cents = int((value * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    if cents <= 0:
        raise BusinessError("El importe debe ser mayor que cero")
    if cents >= MAX_CENTS:
        raise BusinessError("Importe demasiado grande: revisa la cifra")
    return cents


def money(cents: int | None, currency: str = "") -> str:
    """``1250050`` → ``"$ 12.500,50"`` (formato es-AR, con el código si no es ARS)."""
    if cents is None:
        return "—"
    sign = "-" if cents < 0 else ""
    whole, frac = divmod(abs(int(cents)), 100)
    text = f"{whole:,}".replace(",", ".") + f",{frac:02d}"
    if currency in ("", "ARS", "USD", "CLP", "MXN", "COP", "UYU"):
        return f"{sign}$ {text}" + (f" {currency}" if currency not in ("", "ARS") else "")
    return f"{sign}{text} {currency}"


def _day(value: Any, default: date) -> str:
    if value in (None, ""):
        return default.isoformat()
    if not isinstance(value, str) or not _DATE.match(value):
        raise BusinessError("La fecha debe tener formato AAAA-MM-DD")
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise BusinessError(f"Fecha inválida: {value}") from exc
    return value


def period_range(period: str, today: date) -> tuple[str, str]:
    """Rango [desde, hasta] inclusive para hoy / semana / mes / año."""
    if period == "today":
        start = today
    elif period == "week":
        start = today - timedelta(days=today.weekday())
    elif period == "month":
        start = today.replace(day=1)
    elif period == "year":
        start = today.replace(month=1, day=1)
    else:
        raise BusinessError("Período desconocido (today, week, month, year)")
    return start.isoformat(), today.isoformat()


def _text(value: Any, field: str, *, required: bool = False, max_len: int = 500) -> str:
    text = " ".join(str(value or "").split())
    if required and not text:
        raise BusinessError(f"Falta {field}")
    if len(text) > max_len:
        raise BusinessError(f"{field} supera {max_len} caracteres")
    return text


class BusinessStore:
    def __init__(self, db: Database, *, currency: Callable[[], str] = lambda: "ARS",
                 today: Callable[[], date] = date.today) -> None:
        self.db = db
        self.currency = currency
        self.today = today

    # ------------------------------------------------------------------ clientes

    def _client_id(self, ref: Any) -> int | None:
        if ref in (None, ""):
            return None
        c = self.find_client(ref)
        if c is None:
            raise BusinessError(f"No existe el cliente «{ref}»; regístralo primero")
        return c["id"]

    def client(self, client_id: int) -> dict[str, Any] | None:
        rows = self.db.query("SELECT * FROM clients WHERE id = ?", (client_id,))
        return dict(rows[0]) if rows else None

    def find_client(self, ref: Any) -> dict[str, Any] | None:
        if isinstance(ref, int) or (isinstance(ref, str) and ref.strip().isdigit()):
            return self.client(int(ref))
        rows = self.db.query("SELECT * FROM clients WHERE name = ? COLLATE NOCASE", (str(ref).strip(),))
        return dict(rows[0]) if rows else None

    def clients(self, q: str = "", limit: int = 200) -> list[dict[str, Any]]:
        like = f"%{q.strip()}%"
        rows = self.db.query(
            "SELECT c.*, (SELECT COALESCE(SUM(amount_cents), 0) FROM transactions t WHERE t.client_id = c.id"
            " AND t.kind = 'income') AS income_cents,"
            " (SELECT COUNT(*) FROM repairs r WHERE r.client_id = c.id) AS repairs"
            " FROM clients c WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? ORDER BY c.name LIMIT ?",
            (like, like, like, max(1, min(limit, 1000))))
        return [dict(r) for r in rows]

    def save_client(self, name: Any, *, phone: Any = None, email: Any = None, notes: Any = None,
                    client_id: int | None = None) -> dict[str, Any]:
        name = _text(name, "el nombre", required=True, max_len=120)
        data = {"phone": _text(phone, "el teléfono", max_len=40), "email": _text(email, "el email", max_len=120),
                "notes": _text(notes, "las notas", max_len=2000)}
        if data["email"] and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", data["email"]):
            raise BusinessError("Email inválido")
        ensure_no_secret(name, data["notes"])
        existing = self.client(client_id) if client_id else self.find_client(name)
        if client_id and existing is None:
            raise BusinessError(f"No existe el cliente #{client_id}")
        if existing:
            merged = {k: (v if (phone, email, notes)[i] is not None else existing[k])
                      for i, (k, v) in enumerate(data.items())}
            self.db.execute("UPDATE clients SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ?",
                            (name, merged["phone"], merged["email"], merged["notes"], existing["id"]))
            return self.client(existing["id"]) or {}
        cur = self.db.execute("INSERT INTO clients (name, phone, email, notes, created_at) VALUES (?, ?, ?, ?, ?)",
                              (name, data["phone"], data["email"], data["notes"], utcnow()))
        return self.client(int(cur.lastrowid)) or {}

    def delete_client(self, client_id: int) -> bool:
        return self.db.execute("DELETE FROM clients WHERE id = ?", (client_id,)).rowcount > 0

    # ------------------------------------------------------------------ stock

    def product(self, ref: Any) -> dict[str, Any] | None:
        if isinstance(ref, int) or (isinstance(ref, str) and ref.strip().isdigit()):
            rows = self.db.query("SELECT * FROM products WHERE id = ?", (int(ref),))
        else:
            rows = self.db.query("SELECT * FROM products WHERE name = ? COLLATE NOCASE OR (sku != '' AND sku = ?)",
                                 (str(ref).strip(), str(ref).strip()))
        if not rows:
            return None
        p = dict(rows[0])
        p["low"] = p["stock"] <= p["min_stock"]
        return p

    def products(self, q: str = "", *, low_only: bool = False, limit: int = 500) -> list[dict[str, Any]]:
        like = f"%{q.strip()}%"
        where = "(name LIKE ? OR sku LIKE ?)" + (" AND stock <= min_stock" if low_only else "")
        rows = self.db.query(f"SELECT * FROM products WHERE {where} ORDER BY name LIMIT ?",
                             (like, like, max(1, min(limit, 2000))))
        return [{**dict(r), "low": r["stock"] <= r["min_stock"]} for r in rows]

    def save_product(self, name: Any, *, sku: Any = None, min_stock: int | None = None, cost: Any = None,
                     price: Any = None, stock: int | None = None) -> dict[str, Any]:
        name = _text(name, "el nombre", required=True, max_len=120)
        sku_text = _text(sku, "el código", max_len=60) if sku is not None else None
        if min_stock is not None and (not isinstance(min_stock, int) or min_stock < 0):
            raise BusinessError("El stock mínimo debe ser un entero ≥ 0")
        cost_c = to_cents(cost) if cost not in (None, "") else None
        price_c = to_cents(price) if price not in (None, "") else None
        existing = self.product(name)
        ts = utcnow()
        if existing:
            self.db.execute(
                "UPDATE products SET sku = COALESCE(?, sku), min_stock = COALESCE(?, min_stock),"
                " cost_cents = COALESCE(?, cost_cents), price_cents = COALESCE(?, price_cents), updated_at = ?"
                " WHERE id = ?", (sku_text, min_stock, cost_c, price_c, ts, existing["id"]))
            return self.product(existing["id"]) or {}
        if stock is not None and (not isinstance(stock, int) or stock < 0):
            raise BusinessError("El stock inicial debe ser un entero ≥ 0")
        cur = self.db.execute(
            "INSERT INTO products (name, sku, stock, min_stock, cost_cents, price_cents, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (name, sku_text or "", stock or 0, min_stock or 0, cost_c, price_c, ts, ts))
        pid = int(cur.lastrowid)
        if stock:
            self.db.execute("INSERT INTO stock_movements (product_id, delta, reason, created_at) VALUES (?, ?, ?, ?)",
                            (pid, stock, "Stock inicial", ts))
        return self.product(pid) or {}

    def adjust_stock(self, ref: Any, delta: int, reason: str = "") -> dict[str, Any]:
        if not isinstance(delta, int) or delta == 0:
            raise BusinessError("La cantidad debe ser un entero distinto de cero")
        with self.db.transaction() as conn:
            p = self.product(ref)
            if p is None:
                raise BusinessError(f"No existe el producto «{ref}»")
            new = p["stock"] + delta
            if new < 0:
                raise BusinessError(f"Stock insuficiente de «{p['name']}»: hay {p['stock']}")
            conn.execute("UPDATE products SET stock = ?, updated_at = ? WHERE id = ?", (new, utcnow(), p["id"]))
            conn.execute("INSERT INTO stock_movements (product_id, delta, reason, created_at) VALUES (?, ?, ?, ?)",
                         (p["id"], delta, _text(reason, "el motivo", max_len=200), utcnow()))
        return self.product(p["id"]) or {}

    def delete_product(self, product_id: int) -> bool:
        return self.db.execute("DELETE FROM products WHERE id = ?", (product_id,)).rowcount > 0

    # ------------------------------------------------------------------ reparaciones

    def repair(self, repair_id: int) -> dict[str, Any] | None:
        rows = self.db.query("SELECT r.*, c.name AS client, c.phone AS client_phone FROM repairs r"
                             " LEFT JOIN clients c ON c.id = r.client_id WHERE r.id = ?", (repair_id,))
        return dict(rows[0]) if rows else None

    def repairs(self, *, status: str | None = None, open_only: bool = False, limit: int = 200) -> list[dict[str, Any]]:
        where, params = ["1=1"], []
        if status:
            if status not in REPAIR_STATUSES:
                raise BusinessError(f"Estado desconocido: {status}")
            where.append("r.status = ?")
            params.append(status)
        elif open_only:
            where.append("r.status IN ('received', 'in_progress', 'ready')")
        rows = self.db.query(
            "SELECT r.*, c.name AS client, c.phone AS client_phone FROM repairs r"
            f" LEFT JOIN clients c ON c.id = r.client_id WHERE {' AND '.join(where)}"
            " ORDER BY CASE r.status WHEN 'ready' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'received' THEN 2 ELSE 3 END,"
            " r.received_at DESC LIMIT ?", (*params, max(1, min(limit, 1000))))
        return [dict(r) for r in rows]

    def add_repair(self, device: Any, issue: Any, *, client: Any = None, price: Any = None,
                   notes: Any = None) -> dict[str, Any]:
        device = _text(device, "el equipo", required=True, max_len=120)
        issue = _text(issue, "la falla", required=True, max_len=1000)
        notes_t = _text(notes, "las notas", max_len=2000)
        ensure_no_secret(device, issue, notes_t)
        price_c = to_cents(price) if price not in (None, "", 0) else 0
        cur = self.db.execute(
            "INSERT INTO repairs (client_id, device, issue, price_cents, notes, received_at) VALUES (?, ?, ?, ?, ?, ?)",
            (self._client_id(client), device, issue, price_c, notes_t, utcnow()))
        return self.repair(int(cur.lastrowid)) or {}

    def update_repair(self, repair_id: int, *, status: str | None = None, price: Any = None,
                      notes: Any = None) -> dict[str, Any]:
        current = self.repair(repair_id)
        if current is None:
            raise BusinessError(f"No existe la reparación #{repair_id}")
        sets: dict[str, Any] = {}
        if status is not None:
            if status not in REPAIR_STATUSES:
                raise BusinessError(f"Estado desconocido: {status}")
            sets["status"] = status
            # hora local: los informes agrupan por fecha local
            sets["delivered_at"] = datetime.now().isoformat(timespec="seconds") if status == "delivered" else None
        if price not in (None, ""):
            sets["price_cents"] = to_cents(price)
        if notes is not None:
            sets["notes"] = _text(notes, "las notas", max_len=2000)
            ensure_no_secret(sets["notes"])
        if sets:
            cols = ", ".join(f"{k} = ?" for k in sets)
            self.db.execute(f"UPDATE repairs SET {cols} WHERE id = ?", (*sets.values(), repair_id))
        return self.repair(repair_id) or {}

    # ------------------------------------------------------------------ movimientos

    def transaction(self, tx_id: int) -> dict[str, Any] | None:
        rows = self.db.query("SELECT t.*, c.name AS client FROM transactions t LEFT JOIN clients c"
                             " ON c.id = t.client_id WHERE t.id = ?", (tx_id,))
        return dict(rows[0]) if rows else None

    def prepare_transaction(self, kind: Any, amount: Any, description: Any, *, category: Any = None,
                            client: Any = None, repair: Any = None, occurred_on: Any = None) -> dict[str, Any]:
        """Valida y normaliza un movimiento sin guardarlo (para mostrarlo antes de confirmar)."""
        if kind not in KINDS:
            raise BusinessError("kind debe ser 'income' (ingreso) o 'expense' (egreso)")
        description = _text(description, "la descripción", required=True, max_len=300)
        category = _text(category, "la categoría", max_len=60).lower()
        ensure_no_secret(description, category)
        repair_id = None
        if repair not in (None, ""):
            r = self.repair(int(repair))
            if r is None:
                raise BusinessError(f"No existe la reparación #{repair}")
            repair_id = r["id"]
        client_id = self._client_id(client)
        if client_id is None and repair_id is not None:
            client_id = (self.repair(repair_id) or {}).get("client_id")
        return {"kind": kind, "amount_cents": to_cents(amount), "currency": self.currency(),
                "description": description, "category": category, "client_id": client_id,
                "repair_id": repair_id, "occurred_on": _day(occurred_on, self.today())}

    def describe_transaction(self, tx: dict[str, Any]) -> str:
        client = self.client(tx["client_id"]) if tx.get("client_id") else None
        parts = [f"{'INGRESO' if tx['kind'] == 'income' else 'EGRESO'} de {money(tx['amount_cents'], tx['currency'])}",
                 f"«{tx['description']}»", f"fecha {tx['occurred_on']}"]
        if tx.get("category"):
            parts.append(f"categoría {tx['category']}")
        if client:
            parts.append(f"cliente {client['name']}")
        if tx.get("repair_id"):
            parts.append(f"reparación #{tx['repair_id']}")
        return " · ".join(parts)

    def add_transaction(self, kind: Any, amount: Any, description: Any, **kw: Any) -> dict[str, Any]:
        tx = self.prepare_transaction(kind, amount, description, **kw)
        cur = self.db.execute(
            "INSERT INTO transactions (kind, amount_cents, currency, category, description, client_id, repair_id,"
            " occurred_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (tx["kind"], tx["amount_cents"], tx["currency"], tx["category"], tx["description"], tx["client_id"],
             tx["repair_id"], tx["occurred_on"], utcnow()))
        return self.transaction(int(cur.lastrowid)) or {}

    def transactions(self, *, start: str | None = None, end: str | None = None, kind: str | None = None,
                     limit: int = 200) -> list[dict[str, Any]]:
        where, params = ["1=1"], []
        if start:
            where.append("t.occurred_on >= ?")
            params.append(_day(start, self.today()))
        if end:
            where.append("t.occurred_on <= ?")
            params.append(_day(end, self.today()))
        if kind:
            if kind not in KINDS:
                raise BusinessError("kind debe ser income o expense")
            where.append("t.kind = ?")
            params.append(kind)
        rows = self.db.query(
            "SELECT t.*, c.name AS client FROM transactions t LEFT JOIN clients c ON c.id = t.client_id"
            f" WHERE {' AND '.join(where)} ORDER BY t.occurred_on DESC, t.id DESC LIMIT ?",
            (*params, max(1, min(limit, 2000))))
        return [dict(r) for r in rows]

    def delete_transaction(self, tx_id: int) -> bool:
        return self.db.execute("DELETE FROM transactions WHERE id = ?", (tx_id,)).rowcount > 0

    # ------------------------------------------------------------------ informes

    def summary(self, start: str, end: str) -> dict[str, Any]:
        start, end = _day(start, self.today()), _day(end, self.today())
        if start > end:
            raise BusinessError("La fecha inicial es posterior a la final")
        totals = {k: 0 for k in KINDS}
        counts = {k: 0 for k in KINDS}
        for r in self.db.query("SELECT kind, SUM(amount_cents) AS total, COUNT(*) AS n FROM transactions"
                               " WHERE occurred_on BETWEEN ? AND ? GROUP BY kind", (start, end)):
            totals[r["kind"]], counts[r["kind"]] = r["total"], r["n"]
        by_category = [dict(r) for r in self.db.query(
            "SELECT kind, CASE category WHEN '' THEN 'sin categoría' ELSE category END AS category,"
            " SUM(amount_cents) AS total_cents, COUNT(*) AS n FROM transactions"
            " WHERE occurred_on BETWEEN ? AND ? GROUP BY kind, 2 ORDER BY total_cents DESC", (start, end))]
        top_clients = [dict(r) for r in self.db.query(
            "SELECT c.name, SUM(t.amount_cents) AS total_cents FROM transactions t JOIN clients c ON c.id = t.client_id"
            " WHERE t.kind = 'income' AND t.occurred_on BETWEEN ? AND ? GROUP BY c.id ORDER BY 2 DESC LIMIT 5",
            (start, end))]
        repairs = {r["status"]: r["n"] for r in self.db.query("SELECT status, COUNT(*) AS n FROM repairs GROUP BY status")}
        delivered = self.db.query("SELECT COUNT(*) AS n FROM repairs WHERE status = 'delivered'"
                                  " AND substr(delivered_at, 1, 10) BETWEEN ? AND ?", (start, end))[0]["n"]
        return {
            "from": start, "to": end, "currency": self.currency(),
            "income_cents": totals["income"], "expense_cents": totals["expense"],
            "balance_cents": totals["income"] - totals["expense"],
            "transactions": counts["income"] + counts["expense"],
            "by_category": by_category, "top_clients": top_clients,
            "repairs_open": {s: repairs.get(s, 0) for s in OPEN_REPAIRS}, "repairs_delivered": delivered,
            "low_stock": [{"name": p["name"], "stock": p["stock"], "min_stock": p["min_stock"]}
                          for p in self.products(low_only=True)],
        }
