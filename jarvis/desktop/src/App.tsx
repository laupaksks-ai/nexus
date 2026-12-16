import { Square, Workflow } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Sidebar, type ViewId } from "./components/Sidebar";
import { useCore } from "./lib/core-context";
import { AutomationsView } from "./views/AutomationsView";
import { BusinessView } from "./views/BusinessView";
import { ConversationsView } from "./views/ConversationsView";
import { HomeView } from "./views/HomeView";
import { MemoryView } from "./views/MemoryView";
import { ProjectsView } from "./views/ProjectsView";
import { SettingsView } from "./views/SettingsView";
import { SystemView } from "./views/SystemView";

export function App() {
  const [view, setView] = useState<ViewId>("home");
  const { link, linkError, restartCore, chat, stop } = useCore();
  return (
    <div className="app">
      <div className="titlebar" />
      <Sidebar view={view} onChange={setView} />
      <main className="main">
        {link === "offline" && linkError && (
          <div className="banner banner-error">
            <span>{linkError}</span>
            {restartCore && (
              <button type="button" className="btn small ghost" onClick={() => void restartCore()}>
                Reintentar
              </button>
            )}
          </div>
        )}
        {chat.background && view !== "automations" && (
          <div className="banner banner-routine">
            <Workflow size={15} />
            <span>Ejecutando la rutina «{chat.background}» en segundo plano.</span>
            <button type="button" className="btn small ghost" onClick={() => setView("automations")}>
              Ver
            </button>
            <button type="button" className="btn small danger" onClick={stop}>
              <Square size={12} /> Detener
            </button>
          </div>
        )}
        {view === "home" && <HomeView onOpenSettings={() => setView("settings")} />}
        {view === "conversations" && <ConversationsView onOpened={() => setView("home")} />}
        {view === "memory" && <MemoryView />}
        {view === "automations" && <AutomationsView onOpenConversation={() => setView("home")} />}
        {view === "projects" && <ProjectsView />}
        {view === "business" && <BusinessView />}
        {view === "system" && <SystemView />}
        {view === "settings" && <SettingsView />}
      </main>
      <ConfirmDialog />
    </div>
  );
}
