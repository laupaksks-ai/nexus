import { AlertTriangle, Minus, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { BusinessSummary, Client, Product, Repair, RepairStatus, Transaction, TransactionInput } from "../lib/api";
import { useCore } from "../lib/core-context";
import { formatDate, plural } from "../lib/labels";
import { formatMoney, REPAIR_LABEL } from "../lib/money";

type Tab = "summary" | "money" | "repairs" | "stock" | "clients";
const TABS: { id: Tab; label: string }[] = [
  { id: "summary", label: "Resumen" },
  { id: "money", label: "Movimientos" },
  { id: "repairs", label: "Reparaciones" },
  { id: "stock", label: "Stock" },
  { id: "clients", label: "Clientes" },
];
const PERIODS = [
  { id: "today", label: "Hoy" },
  { id: "week", label: "Esta semana" },
  { id: "month", label: "Este mes" },
  { id: "year", label: "Este año" },
];

export function BusinessView() {
  const { api, state } = useCore();
  const [tab, setTab] = useState<Tab>("summary");
  const [error, setError] = useState("");
  const enabled = state?.agents.find((a) => a.id === "business")?.enabled;

  // Ejecuta una operación y muestra el error del núcleo (validaciones) si falla.
  const guard: Guard = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      setError("");
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);

  if (!enabled) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <div className="eyebrow">Módulo opcional</div>
            <h1>Negocio</h1>
          </div>
        </header>
        <p className="muted">Activa el agente Business en Configuración → Agentes para usar este módulo.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Gestión</div>
          <h1>Negocio</h1>
        </div>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tab${tab === t.id ? " active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      {error && <div className="notice notice-error">{error}</div>}
      {api && tab === "summary" && <SummaryTab guard={guard} />}
      {api && tab === "money" && <MoneyTab guard={guard} />}
      {api && tab === "repairs" && <RepairsTab guard={guard} />}
      {api && tab === "stock" && <StockTab guard={guard} />}
      {api && tab === "clients" && <ClientsTab guard={guard} />}
    </div>
  );
}

type Guard = <T>(fn: () => Promise<T>) => Promise<T | null>;

function useClients(guard: Guard) {
  const { api } = useCore();
  const [clients, setClients] = useState<Client[]>([]);
  const load = useCallback(async () => {
    const r = await guard(() => api!.clients());
    if (r) setClients(r.clients);
  }, [api, guard]);
  useEffect(() => {
    void load();
  }, [load]);
  return { clients, reload: load };
}

// ---------------------------------------------------------------- resumen

function SummaryTab({ guard }: { guard: Guard }) {
  const { api } = useCore();
  const [period, setPeriod] = useState("month");
  const [s, setS] = useState<BusinessSummary | null>(null);
  useEffect(() => {
    void guard(() => api!.businessSummary(period)).then((r) => r && setS(r));
  }, [api, guard, period]);
  if (!s) return <div className="muted">Cargando…</div>;
  const c = s.currency;
  return (
    <>
      <div className="row-actions">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" className={`chip${period === p.id ? " chip-on" : ""}`} onClick={() => setPeriod(p.id)}>
            {p.label}
          </button>
        ))}
        <span className="muted small">
          {s.from} a {s.to}
        </span>
      </div>
      <div className="stat-cards">
        <div className="stat-card">
          <span>Ingresos</span>
          <strong className="good">{formatMoney(s.income_cents, c)}</strong>
        </div>
        <div className="stat-card">
          <span>Egresos</span>
          <strong className="bad">{formatMoney(s.expense_cents, c)}</strong>
        </div>
        <div className="stat-card">
          <span>Balance</span>
          <strong className={s.balance_cents < 0 ? "bad" : ""}>{formatMoney(s.balance_cents, c)}</strong>
        </div>
        <div className="stat-card">
          <span>Reparaciones abiertas</span>
          <strong>{s.repairs_open.received + s.repairs_open.in_progress + s.repairs_open.ready}</strong>
          <small>{plural(s.repairs_open.ready, "lista", "listas")} para retirar</small>
        </div>
      </div>
      {s.transactions === 0 && <p className="muted">No hay movimientos registrados en este período.</p>}
      <div className="projects-grid">
        <section className="panel">
          <h2 className="panel-title">Por categoría</h2>
          {s.by_category.length === 0 ? (
            <p className="muted small">Sin datos.</p>
          ) : (
            <table className="table">
              <tbody>
                {s.by_category.map((x) => (
                  <tr key={`${x.kind}-${x.category}`}>
                    <td>{x.category}</td>
                    <td className="muted">{x.kind === "income" ? "Ingreso" : "Egreso"} · {x.n}</td>
                    <td className={`num ${x.kind === "income" ? "good" : "bad"}`}>{formatMoney(x.total_cents, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="panel">
          <h2 className="panel-title">Mejores clientes</h2>
          {s.top_clients.length === 0 ? (
            <p className="muted small">Sin ingresos asociados a clientes.</p>
          ) : (
            <table className="table">
              <tbody>
                {s.top_clients.map((x) => (
                  <tr key={x.name}>
                    <td>{x.name}</td>
                    <td className="num">{formatMoney(x.total_cents, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {s.low_stock.length > 0 && (
            <div className="notice notice-warn">
              <AlertTriangle size={14} /> Stock bajo: {s.low_stock.map((p) => `${p.name} (${p.stock})`).join(", ")}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- movimientos

function MoneyTab({ guard }: { guard: Guard }) {
  const { api } = useCore();
  const { clients } = useClients(guard);
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [draft, setDraft] = useState<TransactionInput>({ kind: "income", amount: "", description: "", category: "" });
  const [preview, setPreview] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  const load = useCallback(async () => {
    const r = await guard(() => api!.transactions());
    if (r) setRows(r.transactions);
  }, [api, guard]);
  useEffect(() => {
    void load();
  }, [load]);
  // Lo que se confirma es exactamente lo que se guarda: cualquier cambio exige revisar de nuevo.
  useEffect(() => setPreview(null), [draft]);

  // Paso 1: el núcleo valida y devuelve los datos normalizados. Paso 2: el usuario confirma.
  const review = async (e: FormEvent) => {
    e.preventDefault();
    const r = await guard(() => api!.previewTransaction(draft));
    if (r) setPreview(r.text);
  };
  const save = async () => {
    const r = await guard(() => api!.createTransaction(draft));
    setPreview(null);
    if (r) {
      setDraft({ ...draft, amount: "", description: "" });
      await load();
    }
  };

  return (
    <>
      <section className="panel">
        <h2 className="panel-title">Registrar movimiento</h2>
        <form className="task-form money-form" onSubmit={review}>
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as TransactionInput["kind"] })} aria-label="Tipo">
            <option value="income">Ingreso</option>
            <option value="expense">Egreso</option>
          </select>
          <input value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} placeholder="Importe, p. ej. 12.500,50" inputMode="decimal" aria-label="Importe" />
          <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Concepto" maxLength={300} aria-label="Concepto" />
          <input value={draft.category ?? ""} onChange={(e) => setDraft({ ...draft, category: e.target.value })} placeholder="Categoría" maxLength={60} aria-label="Categoría" />
          <select value={draft.client ?? ""} onChange={(e) => setDraft({ ...draft, client: e.target.value ? Number(e.target.value) : null })} aria-label="Cliente">
            <option value="">Sin cliente</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input type="date" value={draft.date ?? ""} onChange={(e) => setDraft({ ...draft, date: e.target.value || undefined })} aria-label="Fecha" />
          <button type="submit" className="btn small primary" disabled={!draft.amount.trim() || draft.description.trim().length < 2}>
            Revisar
          </button>
        </form>
        {preview && (
          <div className="confirm-box" role="alertdialog" aria-label="Confirmar movimiento">
            <div>
              <div className="eyebrow">Confirma los datos antes de guardar</div>
              <p>{preview}</p>
            </div>
            <button type="button" className="btn small ghost" onClick={() => setPreview(null)}>
              Corregir
            </button>
            <button type="button" className="btn small primary" onClick={() => void save()}>
              Confirmar y guardar
            </button>
          </div>
        )}
      </section>
      <section className="panel">
        <h2 className="panel-title">Últimos movimientos</h2>
        {rows === null ? (
          <div className="muted">Cargando…</div>
        ) : rows.length === 0 ? (
          <p className="muted small">Sin movimientos registrados.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Concepto</th>
                <th>Categoría</th>
                <th>Cliente</th>
                <th className="num">Importe</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.occurred_on}</td>
                  <td>{t.description}</td>
                  <td className="muted">{t.category || "—"}</td>
                  <td className="muted">{t.client ?? "—"}</td>
                  <td className={`num ${t.kind === "income" ? "good" : "bad"}`}>
                    {t.kind === "expense" ? "−" : "+"}
                    {formatMoney(t.amount_cents, t.currency)}
                  </td>
                  <td className="num">
                    {confirmDel === t.id ? (
                      <span className="inline-confirm">
                        <button type="button" className="btn small danger" onClick={() => void guard(() => api!.deleteTransaction(t.id)).then(() => { setConfirmDel(null); void load(); })}>
                          Eliminar
                        </button>
                        <button type="button" className="btn small ghost" onClick={() => setConfirmDel(null)}>
                          No
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="btn icon ghost" aria-label={`Eliminar movimiento ${t.description}`} onClick={() => setConfirmDel(t.id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- reparaciones

function RepairsTab({ guard }: { guard: Guard }) {
  const { api } = useCore();
  const { clients } = useClients(guard);
  const [openOnly, setOpenOnly] = useState(true);
  const [rows, setRows] = useState<Repair[] | null>(null);
  const [draft, setDraft] = useState({ device: "", issue: "", client: "", price: "" });

  const load = useCallback(async () => {
    const r = await guard(() => api!.repairs(openOnly));
    if (r) setRows(r.repairs);
  }, [api, guard, openOnly]);
  useEffect(() => {
    void load();
  }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await guard(() =>
      api!.createRepair({ device: draft.device, issue: draft.issue, client: draft.client ? Number(draft.client) : null, price: draft.price || undefined }),
    );
    if (r) {
      setDraft({ device: "", issue: "", client: "", price: "" });
      await load();
    }
  };

  return (
    <section className="panel">
      <div className="panel-bar">
        <h2 className="panel-title">Reparaciones</h2>
        <label className="check">
          <input type="checkbox" checked={!openOnly} onChange={(e) => setOpenOnly(!e.target.checked)} /> Incluir entregadas y canceladas
        </label>
      </div>
      <form className="task-form money-form" onSubmit={(e) => void add(e)}>
        <input value={draft.device} onChange={(e) => setDraft({ ...draft, device: e.target.value })} placeholder="Equipo, p. ej. iPhone 12" maxLength={120} aria-label="Equipo" />
        <input value={draft.issue} onChange={(e) => setDraft({ ...draft, issue: e.target.value })} placeholder="Falla" maxLength={1000} aria-label="Falla" />
        <select value={draft.client} onChange={(e) => setDraft({ ...draft, client: e.target.value })} aria-label="Cliente">
          <option value="">Sin cliente</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="Presupuesto" inputMode="decimal" aria-label="Presupuesto" />
        <button type="submit" className="btn small primary" disabled={draft.device.trim().length < 2 || draft.issue.trim().length < 2}>
          <Plus size={14} /> Recibir
        </button>
      </form>
      {rows === null ? (
        <div className="muted">Cargando…</div>
      ) : rows.length === 0 ? (
        <p className="muted small">No hay reparaciones {openOnly ? "abiertas" : ""}.</p>
      ) : (
        <ul className="task-list">
          {rows.map((r) => (
            <li key={r.id} className={`task-row${r.status === "delivered" || r.status === "cancelled" ? " done" : ""}`}>
              <span className="mono muted">#{r.id}</span>
              <div className="task-body">
                <div className="task-title">
                  {r.device} — {r.issue}
                </div>
                <div className="task-meta">
                  {r.client && (
                    <span className="pill pill-project">
                      {r.client}
                      {r.client_phone ? ` · ${r.client_phone}` : ""}
                    </span>
                  )}
                  <span>{r.price_cents ? formatMoney(r.price_cents) : "Sin presupuesto"}</span>
                  <span>Recibida {formatDate(r.received_at)}</span>
                </div>
              </div>
              <select
                value={r.status}
                aria-label={`Estado de la reparación ${r.id}`}
                onChange={(e) => void guard(() => api!.updateRepair(r.id, { status: e.target.value as RepairStatus })).then(load)}
              >
                {Object.entries(REPAIR_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- stock

function StockTab({ guard }: { guard: Guard }) {
  const { api } = useCore();
  const [rows, setRows] = useState<Product[] | null>(null);
  const [draft, setDraft] = useState({ name: "", sku: "", stock: "", min_stock: "", price: "" });

  const load = useCallback(async () => {
    const r = await guard(() => api!.products());
    if (r) setRows(r.products);
  }, [api, guard]);
  useEffect(() => {
    void load();
  }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await guard(() =>
      api!.saveProduct({
        name: draft.name,
        sku: draft.sku || undefined,
        stock: draft.stock ? Number(draft.stock) : undefined,
        min_stock: draft.min_stock ? Number(draft.min_stock) : undefined,
        price: draft.price || undefined,
      }),
    );
    if (r) {
      setDraft({ name: "", sku: "", stock: "", min_stock: "", price: "" });
      await load();
    }
  };
  const adjust = (p: Product, delta: number) => void guard(() => api!.adjustStock(p.id, delta, "Ajuste manual")).then(load);

  return (
    <section className="panel">
      <h2 className="panel-title">Stock</h2>
      <form className="task-form money-form" onSubmit={(e) => void add(e)}>
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Producto" maxLength={120} aria-label="Producto" />
        <input value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} placeholder="Código" maxLength={60} aria-label="Código" />
        <input type="number" min={0} value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: e.target.value })} placeholder="Stock inicial" aria-label="Stock inicial" />
        <input type="number" min={0} value={draft.min_stock} onChange={(e) => setDraft({ ...draft, min_stock: e.target.value })} placeholder="Mínimo" aria-label="Stock mínimo" />
        <input value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="Precio" inputMode="decimal" aria-label="Precio" />
        <button type="submit" className="btn small primary" disabled={!draft.name.trim()}>
          <Plus size={14} /> Guardar
        </button>
      </form>
      {rows === null ? (
        <div className="muted">Cargando…</div>
      ) : rows.length === 0 ? (
        <p className="muted small">Sin productos.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Código</th>
              <th className="num">Precio</th>
              <th className="num">Stock</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name} {p.low && <span className="pill pill-denied">Bajo</span>}
                </td>
                <td className="mono muted">{p.sku || "—"}</td>
                <td className="num">{formatMoney(p.price_cents)}</td>
                <td className="num">
                  {p.stock} <span className="muted small">/ mín. {p.min_stock}</span>
                </td>
                <td className="num">
                  <button type="button" className="btn icon ghost" aria-label={`Restar uno a ${p.name}`} disabled={p.stock === 0} onClick={() => adjust(p, -1)}>
                    <Minus size={13} />
                  </button>
                  <button type="button" className="btn icon ghost" aria-label={`Sumar uno a ${p.name}`} onClick={() => adjust(p, 1)}>
                    <Plus size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- clientes

function ClientsTab({ guard }: { guard: Guard }) {
  const { api } = useCore();
  const { clients, reload } = useClients(guard);
  const [draft, setDraft] = useState({ name: "", phone: "", email: "" });
  const [confirmDel, setConfirmDel] = useState<number | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await guard(() => api!.saveClient({ name: draft.name, phone: draft.phone, email: draft.email }));
    if (r) {
      setDraft({ name: "", phone: "", email: "" });
      await reload();
    }
  };

  return (
    <section className="panel">
      <h2 className="panel-title">Clientes</h2>
      <form className="task-form money-form" onSubmit={(e) => void add(e)}>
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Nombre" maxLength={120} aria-label="Nombre" />
        <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="Teléfono" maxLength={40} aria-label="Teléfono" />
        <input type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="Email" maxLength={120} aria-label="Email" />
        <button type="submit" className="btn small primary" disabled={!draft.name.trim()}>
          <Plus size={14} /> Guardar
        </button>
      </form>
      {clients.length === 0 ? (
        <p className="muted small">Sin clientes.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Teléfono</th>
              <th>Email</th>
              <th className="num">Reparaciones</th>
              <th className="num">Ingresos</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td className="mono">{c.phone || "—"}</td>
                <td>{c.email || "—"}</td>
                <td className="num">{c.repairs}</td>
                <td className="num">{formatMoney(c.income_cents)}</td>
                <td className="num">
                  {confirmDel === c.id ? (
                    <span className="inline-confirm">
                      <button type="button" className="btn small danger" onClick={() => void guard(() => api!.deleteClient(c.id)).then(() => { setConfirmDel(null); void reload(); })}>
                        Eliminar
                      </button>
                      <button type="button" className="btn small ghost" onClick={() => setConfirmDel(null)}>
                        No
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label={`Eliminar cliente ${c.name}`}
                      title="Sus movimientos y reparaciones se conservan sin cliente"
                      onClick={() => setConfirmDel(c.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
