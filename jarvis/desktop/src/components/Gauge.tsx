// Indicador circular para porcentajes reales del sistema.
export function Gauge({ value, label, detail }: { value: number; label: string; detail: string }) {
  const r = 46;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const tone = clamped > 90 ? "bad" : clamped > 75 ? "warn" : "ok";
  return (
    <div className={`gauge tone-${tone}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={r} className="gauge-track" />
        <circle
          cx="60"
          cy="60"
          r={r}
          className="gauge-value"
          strokeDasharray={`${(clamped / 100) * circ} ${circ}`}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="gauge-center">
        <span className="gauge-num">{clamped.toFixed(0)}%</span>
        <span className="gauge-label">{label}</span>
      </div>
      <div className="gauge-detail">{detail}</div>
    </div>
  );
}
