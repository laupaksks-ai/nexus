# J.A.R.V.I.S. — Arquitectura

Documento de la **Fase 1**. Describe el análisis del proyecto, la arquitectura, la
estructura de carpetas, las dependencias, los riesgos y el orden de implementación.

---

## 1. Análisis

J.A.R.V.I.S. es un asistente de escritorio para Windows 10/11 que conversa por voz y
texto, razona con Claude, recuerda, ve la pantalla, investiga en la web y ejecuta
acciones reales en el equipo. Tres propiedades dominan el diseño:

1. **Actúa sobre la máquina del usuario.** Todo lo que el modelo pide hacer pasa por un
   motor de políticas que decide (permitir / pedir confirmación / bloquear) y queda
   registrado. El modelo nunca ejecuta nada directamente.
2. **Vive años y crece por módulos.** Interfaz, núcleo de inteligencia, memoria y
   herramientas son procesos/paquetes separados que se comunican por un protocolo
   versionado. Se puede reemplazar la interfaz o un proveedor de IA sin tocar el resto.
3. **Es honesto.** Ninguna función aparece en la interfaz antes de existir; ninguna
   herramienta devuelve datos inventados; los fallos se informan como fallos.

## 2. Vista general

```
┌──────────────────────────── Electron (desktop/) ─────────────────────────────┐
│  main process                         renderer (React + TypeScript)           │
│  · arranca/vigila el núcleo Python    · Núcleo visual, chat, historial        │
│  · bandeja del sistema, autoarranque  · Sistema, Configuración, permisos      │
│  · token de sesión por lanzamiento    · Confirmaciones de acciones            │
│        │ spawn + env                          │ WebSocket + REST (127.0.0.1)   │
└────────┼──────────────────────────────────────┼───────────────────────────────┘
         ▼                                      ▼
┌──────────────────────────── JARVIS CORE (core/, Python) ─────────────────────┐
│  server.py ─ FastAPI: /api/* (REST) y /ws (eventos en tiempo real)            │
│      │                                                                        │
│  brain/coordinator.py ── bucle de agente (Claude + herramientas)              │
│      │        │                                                               │
│      │   brain/llm.py ── proveedor Claude (streaming, fallback, uso de tokens)│
│      ▼                                                                        │
│  security/policy.py ── niveles 1/2/3, listas permitidas/bloqueadas,           │
│      │                 confirmaciones, parada inmediata                       │
│      ▼                                                                        │
│  tools/ ── registro de herramientas agrupadas por agente                      │
│      │      (system, computer, memory, vision, research, productivity, ...)   │
│      ▼                                                                        │
│  storage/ ── SQLite: conversaciones, auditoría, uso de API, (memoria, ...)    │
│  credentials.py ── Administrador de credenciales de Windows (keyring)             │
└───────────────────────────────────────────────────────────────────────────────┘
```

### Por qué dos procesos

- **Python** concentra el ecosistema necesario: Whisper (faster-whisper), PyAutoGUI /
  pywinauto, psutil, mss para capturas, SDK oficial de Anthropic.
- **Electron + React** da la interfaz holográfica, la bandeja y el instalador.
- El núcleo puede probarse sin interfaz (tests, CLI) y la interfaz puede desarrollarse
  contra un núcleo real en modo desarrollo.

### Agentes especializados

El prompt pide siete agentes coordinados por un coordinador central. Se implementan
como **dominios de herramientas** que comparten un único bucle de razonamiento:

| Agente        | Dominio de herramientas                         | Fase |
|---------------|--------------------------------------------------|------|
| System        | estado del equipo, procesos, hora               | 3    |
| Memory        | guardar / buscar / corregir recuerdos           | 5    |
| Computer      | apps, ventanas, archivos, teclado/mouse         | 6    |
| Vision        | captura y análisis de pantalla                  | 7    |
| Research      | búsqueda y lectura web con fuentes              | 8    |
| Developer     | asistencia de programación                      | 8    |
| Productivity  | rutinas, tareas programadas                     | 9    |
| Business      | ingresos, egresos, stock, clientes, reparaciones| 10   |

El coordinador presenta a Claude sólo las herramientas de los agentes **habilitados**
y permitidos por el nivel de autonomía. Para tareas largas (investigación con muchas
fuentes) un agente puede ejecutar su propio sub‑bucle con un modelo más económico;
esa extensión está prevista en la Fase 8 sin cambiar el protocolo.

**Alternativa considerada:** un proceso por agente con mensajería entre ellos. Se
descartó: multiplica el consumo de recursos y de tokens sin beneficio para un único
usuario; el aislamiento que importa (seguridad) ya lo da el motor de políticas.

## 3. Protocolo interfaz ⇄ núcleo

Ver [`PROTOCOL.md`](PROTOCOL.md). Resumen:

- El núcleo escucha **sólo en 127.0.0.1** en un puerto configurable.
- Cada lanzamiento genera un **token aleatorio** (Electron lo crea y lo pasa al núcleo
  por variable de entorno). El núcleo vigila el proceso de Electron y se cierra si éste
  desaparece, para no quedar huérfano. Toda petición REST y la conexión WebSocket lo exigen:
  impide que una página web abierta en el navegador controle a JARVIS vía localhost.
- Mensajes JSON con campo `type`, versión de protocolo en `/api/health`.

## 4. Seguridad

Ver [`SECURITY.md`](SECURITY.md). Resumen: niveles de autonomía 1–3, cada herramienta
declara su riesgo, las acciones sensibles exigen confirmación explícita del usuario en
la interfaz, hay listas de permitidas/bloqueadas, auditoría de todas las acciones,
botón de parada que cancela el turno en curso, y los permisos sólo se cambian desde la
interfaz local (ninguna herramienta puede modificarlos).

## 5. Estructura de carpetas

```
jarvis/
├── README.md                  instalación y uso
├── config/
│   └── jarvis.example.toml    configuración de ejemplo (sin secretos)
├── docs/
│   ├── ARCHITECTURE.md        este documento
│   ├── PROTOCOL.md            mensajes REST/WebSocket
│   ├── SECURITY.md            modelo de amenazas y permisos
│   └── ROADMAP.md             fases, estado y criterios de aceptación
├── core/                      JARVIS CORE (Python ≥ 3.11)
│   ├── pyproject.toml
│   ├── jarvis_core/
│   │   ├── __main__.py        `python -m jarvis_core`
│   │   ├── config.py          configuración TOML + rutas de datos
│   │   ├── credentials.py     claves en el almacén seguro del sistema
│   │   ├── server.py          FastAPI: REST + WebSocket
│   │   ├── brain/
│   │   │   ├── llm.py         proveedor Claude (streaming, fallback)
│   │   │   ├── coordinator.py bucle de agente + confirmaciones + cancelación
│   │   │   └── prompts.py     prompt de sistema
│   │   ├── security/
│   │   │   └── policy.py      niveles, riesgos, listas, decisiones
│   │   ├── tools/
│   │   │   ├── base.py        Tool, ToolRegistry, ToolResult
│   │   │   └── system.py      herramientas del agente System
│   │   └── storage/
│   │       ├── db.py          SQLite + migraciones versionadas
│   │       └── repos.py       conversaciones, auditoría, consumo, ajustes
│   └── tests/
└── desktop/                   Electron + React + TypeScript (Vite)
    ├── electron/              proceso principal y preload
    └── src/                   interfaz
```

Las fases siguientes agregan `core/jarvis_core/voice/`, `memory/`, `vision/`,
`automation/`, `business/` y sus herramientas en `tools/`.

## 6. Dependencias

| Componente | Dependencia | Motivo |
|---|---|---|
| Núcleo | `anthropic` | SDK oficial de Claude |
| Núcleo | `fastapi`, `uvicorn` | REST + WebSocket |
| Núcleo | `psutil` | información del sistema y procesos |
| Núcleo | `keyring` | Administrador de credenciales de Windows |
| Núcleo | `sqlite3` (stdlib, FTS5) | memoria y registros |
| Voz (F4) | `faster-whisper`, `sounddevice`, `openwakeword` | STT local, palabra clave |
| Voz (F4) | SAPI de Windows (`pyttsx3`) / opcional ElevenLabs | TTS |
| Control (F6) | `pywinauto`, `pyautogui`, `pywin32` | ventanas, teclado, mouse |
| Visión (F7) | `mss`, `Pillow` | capturas; análisis con Claude (visión) |
| Automatización (F9) | `APScheduler` | tareas programadas |
| Escritorio | `electron`, `react`, `vite`, `typescript` | interfaz |
| Instalador (F12) | `electron-builder` (NSIS), `PyInstaller` | instalador único |

## 7. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| El modelo pide una acción destructiva | Pérdida de datos | Motor de políticas, confirmación obligatoria, listas bloqueadas, auditoría |
| Inyección de instrucciones desde webs/pantalla | Acciones no deseadas | Contenido externo marcado como datos; acciones de riesgo siempre confirmadas; los permisos no son modificables por herramientas |
| Otra app local habla con el núcleo | Control remoto | Sólo 127.0.0.1 + token por lanzamiento |
| Claves API filtradas | Coste, abuso | keyring de Windows; nunca en TOML, logs ni respuestas |
| Palabra de activación con falsos positivos | Escucha indebida | Umbral configurable, indicador visible, micrófono apagado por defecto |
| Whisper pesado en CPU | Lentitud | `faster-whisper` con modelo `small`/`base`, carga perezosa, descarga al inactivar |
| Desarrollo en Linux, destino Windows | Fallos sólo en Windows | Código específico aislado detrás de interfaces; CI con runner `windows-latest` (F11) |
| Coste de API | Facturas | Registro de uso por turno, panel de consumo, nivel de esfuerzo configurable |
| Python empaquetado | Instalador grande | PyInstaller en modo carpeta, dependencias de voz/visión opcionales |

## 8. Orden de implementación

Ver [`ROADMAP.md`](ROADMAP.md). Cada fase termina con pruebas automatizadas verdes y
documentación actualizada antes de pasar a la siguiente.
