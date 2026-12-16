# J.A.R.V.I.S. — Hoja de ruta

Cada fase se cierra sólo con pruebas automatizadas verdes y documentación al día.

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Arquitectura, estructura, documentación | ✅ Completa |
| 2 | Interfaz futurista (Electron + React) | ✅ Completa |
| 3 | JARVIS CORE + Claude + herramientas del sistema + seguridad base | ✅ Completa |
| 4 | Voz: palabra clave, Whisper, TTS, interrupción | ⏳ Siguiente |
| 5 | Memoria persistente (SQLite + FTS5 + embeddings) | ✅ Completa |
| 6 | Control de Windows (apps, ventanas, archivos, teclado/mouse) | ✅ Completa* |
| 7 | Visión (capturas visibles y bajo demanda + Claude visión) | ✅ Completa |
| 8 | Investigación web y agentes Research/Developer | ✅ Completa |
| 9 | Automatizaciones y tareas programadas + notificaciones | ✅ Completa |
| 10 | Gestión empresarial | ✅ Completa |
| 11 | Seguridad, pruebas en Windows (CI), optimización | Pendiente |
| 12 | Instalador NSIS (electron-builder + PyInstaller) | Pendiente |

## Qué incluye hoy (Fases 1–3)

**Núcleo (Python)**
- Servidor FastAPI en 127.0.0.1 con token por lanzamiento; REST + WebSocket.
- Coordinador con bucle de herramientas de Claude en streaming, cancelación inmediata,
  confirmaciones por WebSocket con tiempo límite, tope de iteraciones y manejo de
  errores tipados del SDK.
- Fallback del lado servidor ante rechazos (`fallbacks: "default"`).
- Motor de políticas: niveles 1–3, riesgo por herramienta con elevación dinámica,
  listas permitida/bloqueada, auditoría de cada decisión.
- Agente **System**: estado del equipo, fecha/hora, procesos principales (psutil).
- SQLite: conversaciones (con bloques de contenido completos para el historial),
  auditoría, consumo de tokens, ajustes.
- Clave de API en el Administrador de credenciales de Windows (keyring); se niega a
  guardar en almacenes inseguros.

**Interfaz (Electron + React + TypeScript)**
- Proceso principal: arranca el núcleo, genera el token, bandeja del sistema, instancia
  única, inicio con Windows configurable, cierre a bandeja.
- Pantalla principal con núcleo visual animado según el estado (reposo, pensando,
  actuando, esperando confirmación), conversación en streaming, tarjetas de herramientas,
  diálogo de confirmación y botón Detener.
- Secciones funcionales: Inicio, Conversaciones, Sistema (métricas en vivo, auditoría,
  consumo), Configuración (clave, modelo, esfuerzo, nivel, agentes, listas, arranque).
- Las secciones que todavía no tienen backend aparecen deshabilitadas con la fase en que
  se activan; no muestran datos de ejemplo.

## Fase 5 — Memoria persistente

**Núcleo**
- `memory/store.py`: recuerdos por categoría (personal, preferencias, proyectos, negocio,
  conversaciones y decisiones, datos temporales con vencimiento), proyectos y tareas.
- Búsqueda híbrida: FTS5 (insensible a tildes, con prefijos) + embeddings locales
  multilingües (`fastembed`, `paraphrase-multilingual-MiniLM-L12-v2`, 384 dim.) combinados
  con *Reciprocal Rank Fusion*. Umbrales calibrados con frases en español; sin
  coincidencia real no devuelve nada. Si el modelo no está disponible, sigue con FTS5 y
  lo informa. El modelo se descarga una vez, se carga al primer uso y se libera tras
  10 minutos sin uso.
- Contexto automático por mensaje (fecha y hora, recuerdos esenciales, recuerdos
  relacionados, tareas vencidas o de hoy), agregado después del mensaje del usuario para
  no romper la caché del prompt de sistema.
- Herramientas: `remember`, `recall`, `list_memories`, `update_memory`, `forget`,
  `save_project`, `list_projects`, `add_task`, `list_tasks`, `update_task`, `delete_task`.
- Detector de secretos en todo lo que se guarda. REST para la interfaz, con auditoría.

**Interfaz**
- **Memoria**: categorías con conteos, búsqueda por texto o significado, alta, edición
  y borrado con confirmación, importancia, etiquetas, proyecto y vencimiento.
- **Proyectos**: proyectos con estado y carpeta, tareas con vencimiento (vencida / hoy),
  prioridad, filtro por proyecto y completadas.
- Respuestas con fuentes y herramientas con miniatura de lo analizado (para las fases
  de investigación y visión).

## Fase 6 — Control de Windows

**Archivos** (todo SO): listar, buscar por nombre sin importar tildes o con comodines,
leer texto, crear carpetas, escribir (crear / agregar / reemplazar con autorización),
copiar y mover sin sobrescribir nunca, ordenar una carpeta por tipo (primero muestra el
plan), borrar a la Papelera (siempre con autorización), abrir con la app predeterminada
(ejecutables con autorización) y abrir URLs.

**Guardia de rutas** (`security/paths.py`): carpetas permitidas configurables (por
defecto la del usuario sin AppData), alias en español (escritorio, documentos,
descargas…; respeta OneDrive vía `SHGetKnownFolderPath`), rutas resueltas antes de
comprobar (sin escapes por `..` ni enlaces), credenciales / llaves / perfiles de
navegador prohibidos, y la configuración y los datos de JARVIS de sólo lectura.

**Escritorio** (Windows, ctypes): abrir apps del menú Inicio (incluye apps de la Store,
vía `Get-StartApps`) y *App Paths* con búsqueda difusa, alias propios; listar, enfocar,
minimizar/maximizar/restaurar y cerrar ventanas; escribir texto Unicode y atajos con
`SendInput`; mouse; volumen (pycaw, o teclas multimedia como respaldo).

**Procesos y comandos**: forzar el cierre de procesos (sensible; los críticos de Windows
y el propio JARVIS, prohibidos); comandos sólo de la lista autorizada, sin shell, con
tiempo límite y salida acotada; palabras destructivas elevan el riesgo.

**Protección contra envíos**: Enter o texto con salto de línea en apps de mensajería,
correo o navegadores pasa a sensible; `request_authorization` para el paso irreversible
de cualquier flujo (enviar, publicar, pagar).

\* Las funciones Win32 (ventanas, teclado, mouse, volumen, menú Inicio) compilan y
tienen pruebas en vivo de sólo lectura que corren en Windows; la integración continua en
`windows-latest` se agrega en la Fase 11. En este entorno de desarrollo (Linux) se
probaron archivos, rutas, riesgos, comandos y procesos.

## Fase 7 — Visión

**Herramientas** (agente Vision):
- `capture_screen`: captura bajo demanda (pantalla completa, un monitor o una región),
  con `mss`; se reduce al ancho configurado (1024 / 1568 / 2048 px) y se envía a Claude
  como JPEG junto con la escala para convertir coordenadas de la imagen a la pantalla real.
- `capture_window` (Windows): captura sólo una ventana por título, usando el marco real
  de DWM y conciencia de DPI por monitor.
- `analyze_image_file`: analiza una imagen dentro de las carpetas permitidas.

**Visible y configurable**: `capture_screen` y `capture_window` están en la lista
"Pedir permiso siempre" por defecto (incluso en nivel 1); la interfaz muestra una
miniatura de exactamente lo que JARVIS vio en la tarjeta de la herramienta.

**Privacidad**: las capturas sólo existen en memoria durante el turno que las usa. En el
historial guardado (SQLite) se reemplazan por un aviso; nunca se escriben en disco.

**Investigación en vivo**: las búsquedas web del servidor se informan durante el
streaming, así sus tarjetas y fuentes aparecen antes de la respuesta.

## Fase 8 — Investigación y desarrollo

**Research**: búsqueda y lectura web con las herramientas de servidor de Claude
(`web_search` / `web_fetch`, con filtrado dinámico); tarjetas y fuentes en vivo en la
conversación; `save_report` guarda un informe Markdown en `Documentos\JARVIS\Informes`
con su lista de fuentes (sin fuentes no se guarda; nunca sobrescribe). El prompt exige
citar, separar lo confirmado de lo estimado y declarar las búsquedas fallidas.

**Developer** (sólo lectura): `project_overview` (lenguajes, manifiestos con
dependencias y scripts, README, árbol, git), `search_code` (texto o regex, omite
dependencias, compilados y archivos con secretos), `read_code_lines` (líneas
numeradas) y `git_status` (rama, cambios, commits). Escribir usa las herramientas de
archivos con sus autorizaciones.

## Fase 9 — Automatizaciones

**Rutinas**: instrucciones que JARVIS ejecuta solo según un horario (una vez, días de
la semana, mensual o cada N minutos). Se crean desde la vista Automatizaciones o
pidiéndoselo a JARVIS (`create_routine`, siempre con autorización). Cada ejecución es
un turno normal: respeta el nivel de autonomía y pide autorización con el nombre de
la rutina a la vista; queda su conversación y una entrada en el historial.

**Planificador** (`automation/scheduler.py`): revisa cada 30 s; si JARVIS está ocupado
la rutina espera; si la hora pasó hace más de 2 h (equipo apagado) la ejecución se
marca **salteada** en lugar de disparar atrasadas; las ejecuciones cortadas por un
cierre se marcan como error al volver a arrancar.

**Control**: pausar, editar, ejecutar ahora, eliminar y **detener** la que está
corriendo (banner visible en toda la interfaz).

**Notificaciones de Windows**: al terminar una rutina (opcional por rutina) y como
recordatorio de las tareas con hora, una sola vez (se vuelve a avisar si cambia la hora).

## Fase 10 — Gestión empresarial (módulo opcional)

Se activa en Configuración → Agentes (Business). Con el módulo apagado, sus
herramientas no se ofrecen a Claude, la vista Negocio no aparece y la API responde 409.

- **Movimientos**: ingresos y egresos en centavos enteros, con categoría, cliente,
  reparación y fecha local. Acepta importes como `12.500,50`, `12,500.50` o `$ 1.250`.
- **Confirmación de datos**: desde JARVIS, `record_transaction` y `delete_transaction`
  son sensibles (piden autorización en cualquier nivel) y muestran el dato normalizado;
  desde la interfaz, el formulario pasa por "Revisar" → "Confirmar y guardar".
- **Reparaciones** (recibida → en reparación → lista → entregada/cancelada),
  **stock** con mínimos, movimientos y alerta de stock bajo, y **clientes**.
- **Informes**: hoy, semana, mes, año o rango: ingresos, egresos, balance, por
  categoría, mejores clientes, reparaciones abiertas y stock bajo. Sin datos, lo dice.

## Criterios de aceptación de la Fase 4 (próxima)

- Palabra de activación "JARVIS" con `openwakeword` (modelo personalizado) y umbral configurable.
- STT local con `faster-whisper` (`small`, español), VAD para fin de frase.
- TTS con SAPI (voces instaladas en Windows), volumen, selección de voz, modo silencioso.
- Interrupción: si el usuario habla durante la respuesta, se corta el audio.
- El micrófono sólo está abierto con escucha activada; indicador visible en la interfaz.
- Pruebas: pipeline con audio pregrabado, máquina de estados de escucha.
