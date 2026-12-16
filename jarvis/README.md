# J.A.R.V.I.S. — Asistente de IA para Windows

Asistente personal de escritorio para Windows 10/11: conversa por texto o por voz,
razona con Claude, recuerda, controla el equipo, ve la pantalla cuando se lo pedís,
investiga en la web, ejecuta rutinas programadas y, opcionalmente, lleva las cuentas de
un negocio, siempre bajo un motor de permisos que tú controlas.

> **Estado: Fases 1–12 completas**, con instalador para Windows. Ver
> [docs/INSTALL.md](docs/INSTALL.md) para instalar y [docs/ROADMAP.md](docs/ROADMAP.md)
> para el detalle de cada fase.
> Nada en la interfaz simula funciones que aún no existen.

| Documento | Contenido |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Análisis, arquitectura, carpetas, dependencias, riesgos |
| [docs/SECURITY.md](docs/SECURITY.md) | Niveles de autonomía, confirmaciones, auditoría, secretos |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | API REST y WebSocket entre interfaz y núcleo |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Fases y criterios de aceptación |
| [docs/INSTALL.md](docs/INSTALL.md) | Instalación, primer uso, desinstalación, compilación |

## Requisitos

- Windows 10/11 (desarrollo también posible en macOS/Linux)
- Python 3.11 o superior
- Node.js 22 o superior
- Una clave de API de Claude ([console.anthropic.com](https://console.anthropic.com))

## Instalación (desarrollo)

```powershell
# 1. Núcleo
cd jarvis\core
py -3.12 -m venv .venv
.venv\Scripts\pip install -e ".[dev]"

# 2. Interfaz de escritorio
cd ..\desktop
npm install

# 3. Ejecutar (compila, abre Vite y Electron; Electron arranca el núcleo solo)
npm run dev
```

La primera vez, ve a **Configuración → Claude** y pega tu clave de API: se guarda en el
**Administrador de credenciales de Windows**, nunca en archivos. Alternativa: define la
variable de entorno `ANTHROPIC_API_KEY` antes de abrir JARVIS.

### Configuración opcional

Copia [`config/jarvis.example.toml`](config/jarvis.example.toml) a
`%APPDATA%\JARVIS\jarvis.toml` para cambiar puerto, nivel de registro o tiempos de
confirmación. Los datos (base SQLite y registros) viven en `%LOCALAPPDATA%\JARVIS`.

### Compilar la interfaz

```powershell
cd jarvis\desktop
npm run build   # proceso principal + renderer en dist/ y dist-electron/
npm start       # abre la app compilada
```

Instalador NSIS: `npm run build:core` y `npm run dist` (ver [docs/INSTALL.md](docs/INSTALL.md)).

## Uso

- Escribe una instrucción y pulsa **Enter**. Las respuestas llegan en tiempo real.
- Cada herramienta que JARVIS usa aparece como tarjeta con su resultado.
- Si una acción requiere permiso, aparece **Autorización requerida**: Autorizar,
  Rechazar (o Esc). Sin respuesta en 120 s se rechaza.
- **Detener** (cuadrado rojo) corta el turno en curso al instante.
- **Voz** (Configuración → Voz): pulsar para hablar (Ctrl+Espacio), palabra de activación
  ("JARVIS, ¿qué tengo hoy?") o conversación continua. El reconocimiento es local
  (Whisper; el modelo se descarga una vez) y las respuestas se leen con las voces de
  Windows. "JARVIS, detente" corta lo que esté haciendo.
- **Sistema** muestra métricas reales, el registro de acciones y el consumo de tokens.
- **Configuración**: clave, modelo, esfuerzo, nivel de autonomía, herramientas
  permitidas/bloqueadas, agentes, perfil, inicio con Windows y bandeja.

Cerrar la ventana deja a JARVIS en la bandeja del sistema (configurable); "Salir"
desde la bandeja cierra la app y el núcleo.

## Pruebas

```powershell
cd jarvis\core;    .venv\Scripts\pytest       # núcleo: políticas, almacenamiento, servidor, proveedor
cd jarvis\desktop; npm test; npm run typecheck  # interfaz
```

## Estructura

```
jarvis/
├── config/   configuración de ejemplo
├── docs/     arquitectura, seguridad, protocolo, hoja de ruta
├── core/     JARVIS CORE (Python): servidor, coordinador, Claude, políticas, herramientas, SQLite
└── desktop/  Electron + React + TypeScript
```

## Desarrollo de la interfaz en el navegador

Con el núcleo corriendo a mano (`python -m jarvis_core` imprime un token), ejecuta
`npm run dev:web` y abre `http://localhost:5173/?token=<token>`. Las opciones propias de
escritorio (inicio con Windows, bandeja) sólo aparecen dentro de Electron.
