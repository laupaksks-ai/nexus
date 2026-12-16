import { ExternalLink } from "lucide-react";
import type { Source } from "../lib/protocol";

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Fuentes reales devueltas por la búsqueda web; se abren en el navegador del sistema. */
export function SourceList({ sources, max = 8 }: { sources: Source[]; max?: number }) {
  const safe = sources.filter((s) => s.url.startsWith("https://")).slice(0, max);
  if (safe.length === 0) return null;
  return (
    <ul className="sources" aria-label="Fuentes">
      {safe.map((s) => (
        <li key={s.url}>
          <a href={s.url} target="_blank" rel="noreferrer noopener" title={s.url}>
            <ExternalLink size={11} />
            <span className="source-title">{s.title || host(s.url)}</span>
            <span className="source-host">{host(s.url)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
