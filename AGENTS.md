<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Equipo de skills de Claude Code (configurado en `.claude/settings.json`)

Usa la skill más específica para cada trabajo; no encadenes varias que hagan lo mismo.

- **Planificar y construir:** `superpowers:brainstorming` → `superpowers:writing-plans` → `superpowers:executing-plans` / `subagent-driven-development`. Para revisar un plan desde producto/arquitectura: gstack `/autoplan`, `/plan-eng-review`, `/plan-ceo-review`.
- **Depurar y probar:** `superpowers:systematic-debugging`, `superpowers:test-driven-development`, `superpowers:verification-before-completion`. Pruebas de la app en navegador: gstack `/qa` o `example-skills:webapp-testing`.
- **Revisión de código y seguridad:** gstack `/review` para un diff; `/security-review` (integrada) para seguridad. `gstack-ship` solo cuando el usuario pida publicar/crear PR.
- **Diseño UI/UX:** `ui-ux-pro-max` para elegir estilo, paleta, tipografía y guías por stack; `taste-skill:design-taste-frontend` para landing/webs de empresa de alto nivel; `frontend-design` para dirección estética general. Elige una como guía principal por tarea.
- **Arquitectura y diagramas:** `graphify` para entender el código (grafo en `graphify-out/`, consulta con `graphify query|callers|affected`); `archify` para diagramas HTML interactivos y `archify-pr` en PRs con cambios relevantes.
- **Texto:** `humanizer` para que textos para personas (README, copys, correos) no suenen a IA.
- **Seguridad:** las skills de terceros se ejecutan con permisos completos del agente; no ejecutes `./setup`, scripts de instalación ni actualizaciones de skills sin confirmación del usuario.
- **Vídeo:** `creative-studio` para crear anuncios o vídeos desde una descripción (estudio local en `creative-studio/`); `video-use` para editar metraje existente; `hyperframes` para gráficos animados en HTML; las skills `remotion:*` para trabajar en el motor. ElevenLabs es de pago: pide autorización antes de usarlo.
