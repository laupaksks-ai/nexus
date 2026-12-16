import { ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useCore } from "../lib/core-context";
import { RISK_LABEL } from "../lib/labels";

export function ConfirmDialog() {
  const { chat, answerConfirm } = useCore();
  const pending = chat.confirm;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => setTick((n) => n + 1), 500);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") answerConfirm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [pending, answerConfirm]);

  if (!pending) return null;
  const left = Math.max(0, Math.ceil((pending.deadline - Date.now()) / 1000));
  return (
    <div className="modal-backdrop" role="presentation">
      <div className={`modal risk-${pending.risk}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className="modal-icon">
          <ShieldAlert size={26} strokeWidth={1.5} />
        </div>
        <h2 id="confirm-title">Autorización requerida</h2>
        {pending.routine && <p className="modal-routine">Pedida por la rutina programada «{pending.routine}»</p>}
        <p className="modal-desc">{pending.description}</p>
        <dl className="modal-meta">
          <dt>Herramienta</dt>
          <dd>{pending.tool}</dd>
          <dt>Agente</dt>
          <dd>{pending.agent}</dd>
          <dt>Riesgo</dt>
          <dd className={`risk-tag risk-${pending.risk}`}>{RISK_LABEL[pending.risk]}</dd>
        </dl>
        <pre className="modal-input">{JSON.stringify(pending.input, null, 2)}</pre>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => answerConfirm(false)} autoFocus>
            Rechazar
          </button>
          <button type="button" className="btn primary" onClick={() => answerConfirm(true)}>
            Autorizar
          </button>
        </div>
        <div className="modal-timer">Se rechazará automáticamente en {left} s</div>
      </div>
    </div>
  );
}
