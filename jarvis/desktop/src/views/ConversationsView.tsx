import { MessageSquareText, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConversationSummary } from "../lib/api";
import { useCore } from "../lib/core-context";
import { formatDate } from "../lib/labels";

export function ConversationsView({ onOpened }: { onOpened: () => void }) {
  const { api, chat, openConversation, newConversation } = useCore();
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      setItems((await api.conversations()).conversations);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => (items ?? []).filter((c) => c.title.toLowerCase().includes(query.trim().toLowerCase())),
    [items, query],
  );

  const remove = async (id: string) => {
    if (!api) return;
    try {
      await api.deleteConversation(id);
      if (chat.conversationId === id) newConversation();
      setConfirmDelete(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Historial</div>
          <h1>Conversaciones</h1>
        </div>
        <label className="search">
          <Search size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por título" />
        </label>
      </header>
      {error && <div className="notice notice-error">{error}</div>}
      {items === null ? (
        <div className="muted">Cargando…</div>
      ) : filtered.length === 0 ? (
        <div className="empty-page">
          <MessageSquareText size={28} strokeWidth={1.3} />
          <p>{items.length === 0 ? "Todavía no hay conversaciones." : "Ninguna conversación coincide."}</p>
        </div>
      ) : (
        <ul className="conv-list">
          {filtered.map((c) => (
            <li key={c.id} className={`conv-row${chat.conversationId === c.id ? " current" : ""}`}>
              <button
                type="button"
                className="conv-open"
                onClick={async () => {
                  try {
                    await openConversation(c.id);
                    onOpened();
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <span className="conv-title">{c.title}</span>
                <span className="conv-meta">
                  {c.message_count} mensajes · {formatDate(c.updated_at)}
                </span>
              </button>
              {confirmDelete === c.id ? (
                <div className="inline-confirm">
                  <span>¿Eliminar?</span>
                  <button type="button" className="btn small danger" onClick={() => void remove(c.id)}>
                    Eliminar
                  </button>
                  <button type="button" className="btn small ghost" onClick={() => setConfirmDelete(null)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <button type="button" className="btn icon ghost" aria-label="Eliminar conversación" onClick={() => setConfirmDelete(c.id)}>
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
