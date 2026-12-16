# J.A.R.V.I.S. — Hoja de ruta

Cada fase se cierra sólo con pruebas automatizadas verdes y documentación al día.

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Arquitectura, estructura, documentación | ✅ Completa |
| 2 | Interfaz futurista (Electron + React) | ✅ Completa |
| 3 | JARVIS CORE + Claude + herramientas del sistema + seguridad base | ✅ Completa |
| 4 | Voz: palabra clave, Whisper, TTS, interrupción | ✅ Completa |
| 5 | Memoria persistente (SQLite + FTS5 + embeddings) | ✅ Completa |
| 6 | Control de Windows (apps, ventanas, archivos, teclado/mouse) | ✅ Completa* |
| 7 | Visión (capturas visibles y bajo demanda + Claude visión) | ✅ Completa |
| 8 | Investigación web y agentes Research/Developer | ✅ Completa |
| 9 | Automatizaciones y tareas programadas + notificaciones | ✅ Completa |
| 10 | Gestión empresarial | ✅ Completa |
| 11 | Seguridad, pruebas en Windows (CI), optimización | ✅ Completa |
| 12 | Instalador NSIS (electron-builder + PyInstaller) | ✅ Completa |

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

## Fase 4 — Voz

**Reconocimiento (núcleo)**: `voice/stt.py` usa `faster-whisper` en la CPU (int8), con el
modelo elegido en Configuración (`tiny`, `base`, `small`, `medium`). Se descarga una sola
vez en la carpeta de datos, se carga al primer uso y se libera tras 5 minutos sin uso.
`POST /api/voice/transcribe` recibe PCM16 mono (o WAV) y devuelve el texto; el filtro VAD
de Whisper descarta silencios y ruidos, y la pista con la palabra de activación mejora su
grafía sin inventarla (si Whisper solo repite la pista, se descarta). El audio y el texto
no se guardan ni se auditan.

**Escucha (interfaz)**: el micrófono se captura a 16 kHz con un AudioWorklet; un detector
de voz por energía con piso de ruido adaptativo y sensibilidad configurable corta frases
(300 ms de margen previo, fin tras 0,7 s de silencio, máximo 30 s). Modos:

- **Desactivada**: el micrófono nunca se abre.
- **Pulsar para hablar**: botón del micrófono o Ctrl+Espacio; se abre solo mientras grabás.
- **Palabra de activación**: cada frase se transcribe en el equipo y solo se actúa si
  empieza con la palabra (tolerante a "Yarvis", "Harvis", "Járvis", "Jarbis"…). "JARVIS"
  solo deja 8 s para decir la orden. Lo demás se descarta sin mostrarse.
- **Conversación continua**: todo lo que digas se envía.

"JARVIS, detente" (o para, basta, cancelá, stop) detiene el turno en curso y calla la voz.

**Respuestas habladas**: voces instaladas en Windows (SAPI/OneCore) mediante
`speechSynthesis` de Chromium, sin servicios externos: selección de voz, velocidad,
volumen, leer solo cuando se habló por voz / siempre / nunca, y modo silencioso. Se lee el
texto final del turno sin Markdown, enlaces ni código. Las rutinas nunca se leen.
**Interrupción**: si empezás a hablar mientras JARVIS habla, se calla; mientras habla, el
umbral del detector se triplica para no reaccionar a su propia voz.

**Indicadores**: núcleo visual en modo "Escuchando"/"Hablando", línea de estado con lo
último oído, "Micrófono activo" en la barra lateral y botón para pausar la escucha.

**Decisión frente al plan original**: en lugar de `openwakeword` (necesita entrenar un
modelo propio para "JARVIS"), la palabra se detecta sobre la transcripción local. Es más
costoso en CPU con escucha continua (cada frase se transcribe), pero no requiere modelos
adicionales y permite cambiar la palabra desde Configuración.

**Pruebas**: decodificación de audio, transcriptor con modelo falso (eco de la pista,
descarga, liberación), rutas 413/422/503, Whisper real con silencio y ruido (si el modelo
está descargado), detector de voz, palabra de activación, texto hablado y la máquina de
estados de la voz. Verificado de punta a punta en Chromium con un micrófono simulado que
reproduce una orden grabada.

## Fase 11 — Seguridad, pruebas en Windows y optimización

- **CI** (`.github/workflows/jarvis.yml`): todas las pruebas del núcleo y de la interfaz
  corren en `windows-latest` y `ubuntu-latest` en cada cambio. La primera ejecución en
  Windows encontró dos diferencias reales (resolución del reloj monótono y carpetas
  conocidas del sistema) que se corrigieron.
- **Auditoría de dependencias**: `pip-audit` y `npm audit` (dependencias que se
  distribuyen, nivel alto) bloquean el pipeline.
- **Electron**: solo se concede el micrófono a la interfaz propia; cámara, captura del
  navegador y demás permisos se rechazan. Sin navegación fuera de la interfaz.
- **Privacidad y modo sin conexión**: los modelos locales ya descargados (Whisper y
  embeddings) se cargan sin consultar internet.
- **Recursos**: los modelos se cargan al primer uso y se liberan tras 5 (voz) o 10
  (memoria) minutos sin uso; el micrófono solo está abierto en los modos que lo necesitan.

## Fase 12 — Instalador

- `core/packaging/jarvis-core.spec`: el núcleo congelado con PyInstaller (carpeta, sin
  Python instalado en el equipo). Los modelos no se incluyen: se descargan al primer uso.
- `desktop/electron-builder.yml`: instalador NSIS por usuario, sin administrador,
  carpeta elegible, accesos directos y conserva los datos al desinstalar.
- En CI (Windows): se congela el núcleo, se arranca el ejecutable y se comprueban
  `/api/health`, `/api/state` y `/api/voice/status`; luego se genera
  `JARVIS-Setup-<versión>.exe` como artefacto.
- Verificado además fuera de Windows: el núcleo congelado responde y transcribe con
  Whisper, y la aplicación empaquetada arranca su núcleo, se conecta y lo cierra al salir.
- Pendiente fuera del código: firma digital del instalador (requiere un certificado de
  firma de código); sin ella SmartScreen muestra una advertencia.

Guía de instalación: [INSTALL.md](INSTALL.md).
