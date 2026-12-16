import { useState } from "react";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Sidebar, type ViewId } from "./components/Sidebar";
import { useCore } from "./lib/core-context";
import { ConversationsView } from "./views/ConversationsView";
import { HomeView } from "./views/HomeView";
import { MemoryView } from "./views/MemoryView";
import { ProjectsView } from "./views/ProjectsView";
import { SettingsView } from "./views/SettingsView";
import { SystemView } from "./views/SystemView";

export function App() {
  const [view, setView] = useState<ViewId>("home");
  const { link, linkError, restartCore } = useCore();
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
        {view === "home" && <HomeView onOpenSettings={() => setView("settings")} />}
        {view === "conversations" && <ConversationsView onOpened={() => setView("home")} />}
        {view === "memory" && <MemoryView />}
        {view === "projects" && <ProjectsView />}
        {view === "system" && <SystemView />}
        {view === "settings" && <SettingsView />}
      </main>
      <ConfirmDialog />
    </div>
  );
}
