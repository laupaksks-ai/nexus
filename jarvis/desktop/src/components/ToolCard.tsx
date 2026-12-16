import { CheckCircle2, CircleSlash, Loader2, ShieldAlert, Wrench, XCircle } from "lucide-react";
import type { ChatItem } from "../lib/chat";
import { SourceList } from "./SourceList";
import { DECISION_LABEL } from "../lib/labels";

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

export function ToolCard({ item }: { item: ToolItem }) {
  const blocked = item.decision === "denied" || item.decision === "blocked";
  const pending = item.result === null;
  const icon = blocked ? (
    <CircleSlash size={15} />
  ) : pending ? (
    item.decision === "confirm" ? <ShieldAlert size={15} /> : <Loader2 size={15} className="spin" />
  ) : item.result!.ok ? (
    <CheckCircle2 size={15} />
  ) : (
    <XCircle size={15} />
  );
  const tone = blocked || (item.result && !item.result.ok) ? "bad" : pending ? "busy" : "ok";
  const hasInput = item.input && typeof item.input === "object" && Object.keys(item.input as object).length > 0;
  return (
    <div className={`tool-card tone-${tone}`}>
      <div className="tool-head">
        <Wrench size={13} />
        <span className="tool-name">{item.tool}</span>
        {item.agent && <span className="tool-agent">{item.agent}</span>}
        <span className="tool-state">
          {icon}
          {pending && !blocked ? DECISION_LABEL[item.decision] : blocked ? DECISION_LABEL[item.decision] : item.result!.summary}
        </span>
      </div>
      {hasInput ? <code className="tool-input">{JSON.stringify(item.input)}</code> : null}
      {blocked && <div className="tool-reason">{item.result?.summary ?? item.reason}</div>}
      {item.result?.preview && (
        <figure className="tool-preview">
          <img src={item.result.preview} alt="Imagen que analizó JARVIS" />
          <figcaption>Esto es lo que JARVIS vio</figcaption>
        </figure>
      )}
      {item.result?.sources && <SourceList sources={item.result.sources} max={5} />}
    </div>
  );
}
