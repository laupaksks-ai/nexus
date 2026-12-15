export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando">
      <div className="space-y-2">
        <div className="shimmer h-3 w-24 rounded bg-muted/50" />
        <div className="shimmer h-7 w-56 rounded bg-muted/50" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="shimmer h-[104px] rounded-xl border border-border bg-card/60" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="shimmer h-80 rounded-xl border border-border bg-card/60" />
        <div className="shimmer h-80 rounded-xl border border-border bg-card/60" />
      </div>
    </div>
  );
}
