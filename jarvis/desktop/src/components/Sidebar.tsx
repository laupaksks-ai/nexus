import { Bot, Brain, Mic, Briefcase, Cpu, FolderKanban, Home, MessagesSquare, Settings2, Workflow } from "lucide-react";
import type { ComponentType } from "react";
import { useCore } from "../lib/core-context";
import { LEVEL_LABEL } from "../lib/labels";
import { useVoice } from "../lib/voice-context";

export type ViewId =
  | "home"
  | "conversations"
  | "memory"
  | "automations"
  | "projects"
  | "business"
  | "system"
  | "settings";

interface NavItem {
  id: ViewId;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  phase?: number; // fase en que se habilita; sin fase = disponible
  agent?: string; // módulo opcional: sólo aparece si el agente está habilitado
}

export const NAV: NavItem[] = [
  { id: "home", label: "Inicio", icon: Home },
  { id: "conversations", label: "Conversaciones", icon: MessagesSquare },
  { id: "memory", label: "Memoria", icon: Brain },
  { id: "automations", label: "Automatizaciones", icon: Workflow },
  { id: "projects", label: "Proyectos", icon: FolderKanban },
  { id: "business", label: "Negocio", icon: Briefcase, agent: "business" },
  { id: "system", label: "Sistema", icon: Cpu },
  { id: "settings", label: "Configuración", icon: Settings2 },
];

export function Sidebar({ view, onChange }: { view: ViewId; onChange: (v: ViewId) => void }) {
  const { link, state } = useCore();
  const level = state?.autonomy_level ?? 1;
  const { micOpen } = useVoice();
  return (
    <aside className="sidebar">
      <div className="brand">
        <Bot size={22} strokeWidth={1.5} />
        <div>
          <div className="brand-name">J.A.R.V.I.S.</div>
          <div className="brand-sub">Asistente personal</div>
        </div>
      </div>
      <nav className="nav" aria-label="Secciones">
        {NAV.filter((n) => !n.agent || state?.agents.find((a) => a.id === n.agent)?.enabled).map(({ id, label, icon: Icon, phase }) => {
          const locked = phase !== undefined;
          return (
            <button
              key={id}
              type="button"
              className={`nav-item${view === id ? " active" : ""}`}
              onClick={() => onChange(id)}
              disabled={locked}
              title={locked ? `Se habilita en la Fase ${phase}` : undefined}
              aria-current={view === id ? "page" : undefined}
            >
              <Icon size={17} strokeWidth={1.6} />
              <span>{label}</span>
              {locked && <span className="nav-phase">F{phase}</span>}
            </button>
          );
        })}
      </nav>
      {micOpen && (
        <div className="sidebar-mic" role="status">
          <Mic size={13} /> Micrófono activo
        </div>
      )}
      <div className="sidebar-foot">
        <div className={`link-dot link-${link}`} />
        <div>
          <div className="foot-title">
            {link === "online" ? "Núcleo en línea" : link === "offline" ? "Núcleo desconectado" : "Conectando…"}
          </div>
          <div className="foot-sub">
            Nivel {level} · {LEVEL_LABEL[level].name}
          </div>
        </div>
      </div>
    </aside>
  );
}
