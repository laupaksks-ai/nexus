"""Agente Business — ingresos, egresos, stock, clientes y reparaciones.

Módulo opcional: sólo se ofrece a Claude si el agente está habilitado en
Configuración. Registrar o borrar un movimiento de dinero es **sensible**: siempre se
muestra el dato normalizado (tipo, importe formateado, fecha, cliente) y se pide
confirmación, en cualquier nivel de autonomía. Los demás registros son acciones
comunes (piden confirmación en el nivel 2).
"""

from __future__ import annotations

import json
from typing import Any

from ..business import BusinessError, money, period_range
from ..security.secrets_guard import SecretRejected
from ..services import Services
from .base import Risk, Tool, ToolRegistry, ToolResult

STATUS_LABEL = {"received": "recibida", "in_progress": "en reparación", "ready": "lista para retirar",
                "delivered": "entregada", "cancelled": "cancelada"}


def _json(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def register(registry: ToolRegistry, services: Services) -> None:
    biz = services.business

    def cur() -> str:
        return biz.currency()

    def safe(fn):
        def wrapper(args: dict[str, Any]) -> ToolResult:
            try:
                return fn(args)
            except (BusinessError, SecretRejected) as exc:
                return ToolResult.error(str(exc))
        return wrapper

    def tx_view(t: dict[str, Any]) -> dict[str, Any]:
        return {"id": t["id"], "kind": t["kind"], "amount": money(t["amount_cents"], t["currency"]),
                "description": t["description"], "category": t["category"], "client": t.get("client"),
                "repair_id": t["repair_id"], "date": t["occurred_on"]}

    def repair_view(r: dict[str, Any]) -> dict[str, Any]:
        return {"id": r["id"], "device": r["device"], "issue": r["issue"], "client": r.get("client"),
                "client_phone": r.get("client_phone"), "status": STATUS_LABEL[r["status"]],
                "price": money(r["price_cents"], cur()) if r["price_cents"] else "sin presupuesto",
                "received_at": r["received_at"], "delivered_at": r["delivered_at"], "notes": r["notes"]}

    def product_view(p: dict[str, Any]) -> dict[str, Any]:
        return {"id": p["id"], "name": p["name"], "sku": p["sku"], "stock": p["stock"], "min_stock": p["min_stock"],
                "low_stock": p["low"], "cost": money(p["cost_cents"], cur()) if p["cost_cents"] else None,
                "price": money(p["price_cents"], cur()) if p["price_cents"] else None}

    # ------------------------------------------------------------------ lectura

    @safe
    def business_summary(args: dict[str, Any]) -> ToolResult:
        if args.get("from") or args.get("to"):
            start, end = args.get("from") or args.get("to"), args.get("to") or biz.today().isoformat()
        else:
            start, end = period_range(args.get("period", "month"), biz.today())
        s = biz.summary(start, end)
        c = s["currency"]
        view = {
            "from": s["from"], "to": s["to"], "transactions": s["transactions"],
            "income": money(s["income_cents"], c), "expense": money(s["expense_cents"], c),
            "balance": money(s["balance_cents"], c),
            "by_category": [{"kind": x["kind"], "category": x["category"], "count": x["n"],
                             "total": money(x["total_cents"], c)} for x in s["by_category"]],
            "top_clients": [{"name": x["name"], "total": money(x["total_cents"], c)} for x in s["top_clients"]],
            "repairs_open": {STATUS_LABEL[k]: v for k, v in s["repairs_open"].items()},
            "repairs_delivered": s["repairs_delivered"], "low_stock": s["low_stock"],
        }
        if not s["transactions"]:
            view["note"] = "No hay movimientos registrados en el período."
        return ToolResult(True, _json(view), f"{s['from']} a {s['to']}: balance {view['balance']}")

    @safe
    def list_transactions(args: dict[str, Any]) -> ToolResult:
        rows = biz.transactions(start=args.get("from"), end=args.get("to"), kind=args.get("kind"),
                                limit=args.get("limit", 50))
        return ToolResult(True, _json({"transactions": [tx_view(t) for t in rows]}), f"{len(rows)} movimientos")

    def find_clients(args: dict[str, Any]) -> ToolResult:
        rows = biz.clients(args.get("query", ""), limit=args.get("limit", 20))
        items = [{**{k: r[k] for k in ("id", "name", "phone", "email", "notes", "repairs")},
                  "income": money(r["income_cents"], cur())} for r in rows]
        return ToolResult(True, _json({"clients": items}), f"{len(items)} clientes")

    def list_products(args: dict[str, Any]) -> ToolResult:
        rows = biz.products(args.get("query", ""), low_only=args.get("low_stock_only", False))
        return ToolResult(True, _json({"products": [product_view(p) for p in rows]}), f"{len(rows)} productos")

    @safe
    def list_repairs(args: dict[str, Any]) -> ToolResult:
        rows = biz.repairs(status=args.get("status"), open_only=args.get("open_only", True))
        return ToolResult(True, _json({"repairs": [repair_view(r) for r in rows]}), f"{len(rows)} reparaciones")

    # ------------------------------------------------------------------ registros

    def tx_kwargs(a: dict[str, Any]) -> dict[str, Any]:
        return {"category": a.get("category"), "client": a.get("client"), "repair": a.get("repair_id"),
                "occurred_on": a.get("date")}

    def describe_tx(a: dict[str, Any]) -> str:
        try:
            tx = biz.prepare_transaction(a.get("kind"), a.get("amount"), a.get("description"), **tx_kwargs(a))
        except (BusinessError, SecretRejected) as exc:
            return f"Registrar un movimiento con datos inválidos ({exc}); se rechazará"
        return "Registrar " + biz.describe_transaction(tx)

    @safe
    def record_transaction(args: dict[str, Any]) -> ToolResult:
        t = biz.add_transaction(args["kind"], args["amount"], args["description"], **tx_kwargs(args))
        return ToolResult(True, _json(tx_view(t)),
                          f"{'Ingreso' if t['kind'] == 'income' else 'Egreso'} {money(t['amount_cents'], t['currency'])}"
                          f" registrado (#{t['id']})")

    def describe_delete(a: dict[str, Any]) -> str:
        t = biz.transaction(a.get("id", 0))
        return f"BORRAR el movimiento #{a.get('id')}: " + (
            biz.describe_transaction(t) if t else "no existe")

    @safe
    def delete_transaction(args: dict[str, Any]) -> ToolResult:
        if not biz.delete_transaction(args["id"]):
            return ToolResult.error(f"No existe el movimiento #{args['id']}")
        return ToolResult(True, _json({"deleted": args["id"]}), f"Movimiento #{args['id']} eliminado")

    @safe
    def save_client(args: dict[str, Any]) -> ToolResult:
        c = biz.save_client(args["name"], phone=args.get("phone"), email=args.get("email"), notes=args.get("notes"))
        return ToolResult(True, _json(c), f"Cliente {c['name']} guardado")

    @safe
    def save_product(args: dict[str, Any]) -> ToolResult:
        p = biz.save_product(args["name"], sku=args.get("sku"), min_stock=args.get("min_stock"),
                             cost=args.get("cost"), price=args.get("price"), stock=args.get("initial_stock"))
        return ToolResult(True, _json(product_view(p)), f"{p['name']}: stock {p['stock']}")

    @safe
    def adjust_stock(args: dict[str, Any]) -> ToolResult:
        p = biz.adjust_stock(args["product"], args["delta"], args.get("reason", ""))
        view = product_view(p)
        alerts = services.settings.load().business.get("low_stock_alerts", True)
        if alerts and p["low"]:
            view["alert"] = f"Stock bajo: quedan {p['stock']} (mínimo {p['min_stock']})"
        return ToolResult(True, _json(view), f"{p['name']}: stock {p['stock']}" + (" ⚠ bajo" if "alert" in view else ""))

    @safe
    def register_repair(args: dict[str, Any]) -> ToolResult:
        r = biz.add_repair(args["device"], args["issue"], client=args.get("client"), price=args.get("price"),
                           notes=args.get("notes"))
        return ToolResult(True, _json(repair_view(r)), f"Reparación #{r['id']} registrada: {r['device']}")

    @safe
    def update_repair(args: dict[str, Any]) -> ToolResult:
        r = biz.update_repair(args["id"], status=args.get("status"), price=args.get("price"), notes=args.get("notes"))
        return ToolResult(True, _json(repair_view(r)), f"Reparación #{r['id']}: {STATUS_LABEL[r['status']]}")

    def describe_repair(a: dict[str, Any]) -> str:
        price = a.get("price")
        return (f"Registrar reparación: {a.get('device')} — «{a.get('issue')}»"
                + (f" · cliente {a['client']}" if a.get("client") else "")
                + (f" · presupuesto {price}" if price else ""))

    # ------------------------------------------------------------------ esquemas

    def obj(props: dict[str, Any], required: tuple[str, ...] = ()) -> dict[str, Any]:
        return {"type": "object", "properties": props, "required": list(required), "additionalProperties": False}

    day = {"type": "string", "description": "Fecha local AAAA-MM-DD."}
    amount = {"type": "number", "exclusiveMinimum": 0, "description": "Importe en la moneda configurada (no en centavos)."}
    client_ref = {"type": ["string", "integer"], "description": "Nombre exacto o número del cliente."}
    for tool in (
        Tool("business_summary", "business",
             "Informe del negocio: ingresos, egresos, balance, por categoría, mejores clientes, reparaciones abiertas "
             "y stock bajo. Período: today, week, month (por defecto) o year; o un rango from/to.",
             obj({"period": {"type": "string", "enum": ["today", "week", "month", "year"]}, "from": day, "to": day}),
             Risk.READ, business_summary),
        Tool("list_transactions", "business", "Lista movimientos de dinero (ingresos/egresos) con filtros.",
             obj({"from": day, "to": day, "kind": {"type": "string", "enum": ["income", "expense"]},
                  "limit": {"type": "integer", "minimum": 1, "maximum": 500}}), Risk.READ, list_transactions),
        Tool("record_transaction", "business",
             "Registra un ingreso o egreso. Antes de llamarla, confirma con el usuario importe, concepto y fecha si "
             "no los dijo explícitamente: nunca inventes cifras. El sistema muestra los datos y pide autorización.",
             obj({"kind": {"type": "string", "enum": ["income", "expense"]}, "amount": amount,
                  "description": {"type": "string", "minLength": 2, "maxLength": 300},
                  "category": {"type": "string", "maxLength": 60}, "client": client_ref,
                  "repair_id": {"type": "integer", "minimum": 1}, "date": day},
                 ("kind", "amount", "description")),
             Risk.SENSITIVE, record_transaction, describe=describe_tx),
        Tool("delete_transaction", "business", "Elimina un movimiento de dinero por su número.",
             obj({"id": {"type": "integer", "minimum": 1}}, ("id",)), Risk.SENSITIVE, delete_transaction,
             describe=describe_delete),
        Tool("find_clients", "business", "Busca clientes por nombre, teléfono o email (vacío: todos).",
             obj({"query": {"type": "string", "maxLength": 120}, "limit": {"type": "integer", "minimum": 1,
                                                                            "maximum": 200}}),
             Risk.READ, find_clients),
        Tool("save_client", "business", "Crea un cliente o actualiza sus datos (por nombre).",
             obj({"name": {"type": "string", "minLength": 1, "maxLength": 120},
                  "phone": {"type": "string", "maxLength": 40}, "email": {"type": "string", "maxLength": 120},
                  "notes": {"type": "string", "maxLength": 2000}}, ("name",)),
             Risk.ACTION, save_client, describe=lambda a: f"Guardar cliente {a.get('name')}"
             + "".join(f" · {k}: {a[k]}" for k in ("phone", "email") if a.get(k))),
        Tool("list_products", "business", "Lista productos con stock (o sólo los que están en el mínimo o debajo).",
             obj({"query": {"type": "string", "maxLength": 120}, "low_stock_only": {"type": "boolean"}}),
             Risk.READ, list_products),
        Tool("save_product", "business", "Crea un producto o actualiza código, stock mínimo, costo o precio.",
             obj({"name": {"type": "string", "minLength": 1, "maxLength": 120}, "sku": {"type": "string", "maxLength": 60},
                  "min_stock": {"type": "integer", "minimum": 0}, "initial_stock": {"type": "integer", "minimum": 0},
                  "cost": amount, "price": amount}, ("name",)),
             Risk.ACTION, save_product, describe=lambda a: f"Guardar producto {a.get('name')}"),
        Tool("adjust_stock", "business",
             "Suma (delta positivo) o resta (negativo) unidades de un producto, con el motivo (venta, compra, ajuste).",
             obj({"product": {"type": ["string", "integer"]}, "delta": {"type": "integer"},
                  "reason": {"type": "string", "maxLength": 200}}, ("product", "delta")),
             Risk.ACTION, adjust_stock,
             describe=lambda a: f"{'Sumar' if a.get('delta', 0) > 0 else 'Restar'} {abs(a.get('delta', 0))} unidades "
                                f"de {a.get('product')}" + (f" ({a['reason']})" if a.get("reason") else "")),
        Tool("list_repairs", "business", "Lista reparaciones (por defecto sólo las abiertas).",
             obj({"status": {"type": "string", "enum": list(STATUS_LABEL)}, "open_only": {"type": "boolean"}}),
             Risk.READ, list_repairs),
        Tool("register_repair", "business", "Registra un equipo recibido para reparar.",
             obj({"device": {"type": "string", "minLength": 2, "maxLength": 120},
                  "issue": {"type": "string", "minLength": 2, "maxLength": 1000}, "client": client_ref,
                  "price": amount, "notes": {"type": "string", "maxLength": 2000}}, ("device", "issue")),
             Risk.ACTION, register_repair, describe=describe_repair),
        Tool("update_repair", "business",
             "Cambia el estado de una reparación (in_progress, ready, delivered, cancelled), el presupuesto o notas. "
             "Cobrar es otro paso: record_transaction con repair_id.",
             obj({"id": {"type": "integer", "minimum": 1}, "status": {"type": "string", "enum": list(STATUS_LABEL)},
                  "price": amount, "notes": {"type": "string", "maxLength": 2000}}, ("id",)),
             Risk.ACTION, update_repair,
             describe=lambda a: f"Reparación #{a.get('id')}"
             + (f" → {STATUS_LABEL.get(a.get('status'), a.get('status'))}" if a.get("status") else "")
             + (f" · presupuesto {a['price']}" if a.get("price") else "")),
    ):
        registry.register(tool)
