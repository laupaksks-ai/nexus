# J.A.R.V.I.S. — Instalación

## Requisitos

- Windows 10 (21H2 o posterior) u 11, 64 bits.
- 8 GB de RAM recomendados (4 GB mínimo; el reconocimiento de voz `small` usa ~1 GB).
- ~1,5 GB libres: ~800 MB la aplicación y, al usarse por primera vez, los modelos locales
  (búsqueda semántica ~220 MB; Whisper `small` ~470 MB).
- Conexión a internet para hablar con Claude y para la primera descarga de cada modelo.
- Una clave de API de Claude (https://console.anthropic.com → API Keys).
- Micrófono (opcional, para la voz).

## Instalar

1. Descargá `JARVIS-Setup-<versión>.exe` (artefacto **JARVIS-Setup** del workflow
   `jarvis` de GitHub Actions, o el que te hayan compartido).
2. Ejecutalo. Se instala **solo para tu usuario**, sin permisos de administrador, en
   `%LOCALAPPDATA%\Programs\JARVIS` (se puede cambiar la carpeta).
3. El instalador no está firmado digitalmente: Windows SmartScreen puede mostrar
   "Windows protegió su PC" → **Más información** → **Ejecutar de todas formas**.
   Verificá antes que el archivo venga de una fuente en la que confiás.

Se crean accesos en el menú Inicio y el escritorio.

## Primer uso

1. Abrí J.A.R.V.I.S. El indicador inferior izquierdo pasa a **Núcleo en línea**.
2. **Configuración → Claude**: pegá tu clave de API, **Guardar en almacén seguro** y **Probar conexión**. La clave se
   guarda en el **Administrador de credenciales de Windows**; nunca en archivos.
3. **Configuración → Permisos y autonomía**: empezá en **Nivel 1 (Consulta)** y subí
   cuando quieras que actúe sobre el equipo.
4. **Configuración → Voz** (opcional): elegí un modo. La primera vez que hables se
   descarga el modelo de Whisper elegido; después funciona sin internet. Si Windows
   pregunta, permití el acceso al micrófono (Configuración de Windows → Privacidad y
   seguridad → Micrófono → "Permitir que las aplicaciones de escritorio accedan").
5. **Configuración → Aplicación**: inicio con Windows y cerrar a la bandeja.

## Dónde guarda las cosas

| Qué | Dónde |
|---|---|
| Clave de API | Administrador de credenciales de Windows (`JARVIS`) |
| Base de datos (conversaciones, memoria, rutinas, negocio, auditoría) | `%LOCALAPPDATA%\JARVIS\jarvis.db` |
| Modelos locales (Whisper, embeddings) | `%LOCALAPPDATA%\JARVIS\models` |
| Registros del núcleo | `%LOCALAPPDATA%\JARVIS\logs` |
| Configuración avanzada (opcional) | `%APPDATA%\JARVIS\jarvis.toml` — ejemplo en `resources\jarvis.example.toml` de la carpeta de instalación |
| Informes de investigación | `Documentos\JARVIS\Informes` |

## Actualizar

Instalá la versión nueva encima: se conservan la clave, la base de datos y los modelos.
Las migraciones de la base se aplican solas al arrancar.

## Desinstalar

Configuración de Windows → Aplicaciones → **JARVIS** → Desinstalar. Para no dejar rastro:

1. Borrá `%LOCALAPPDATA%\JARVIS` y `%APPDATA%\JARVIS`.
2. Administrador de credenciales → Credenciales de Windows → borrá la entrada `JARVIS`
   (o antes de desinstalar: Configuración → Claude → **Eliminar**).

## Compilar desde el código

Requisitos: Windows 10/11, Python 3.12, Node.js 22, Git.

```powershell
git clone <repositorio> ; cd <repositorio>\jarvis

# Núcleo
cd core
py -3.12 -m venv .venv
.venv\Scripts\pip install -e ".[dev]"
.venv\Scripts\pytest -q

# Interfaz
cd ..\desktop
npm ci
npm test ; npm run typecheck

# Desarrollo (Vite + Electron; Electron arranca el núcleo del .venv)
npm run dev

# Instalador
npm run build:core   # PyInstaller → core\dist\jarvis-core
npm run dist         # electron-builder → desktop\release\JARVIS-Setup-<versión>.exe
```

`npm run pack` genera la aplicación sin instalador (`release\win-unpacked`) para
probarla rápido.

El workflow `.github/workflows/jarvis.yml` hace lo mismo en cada cambio: pruebas en
Windows y Linux, auditoría de dependencias, núcleo congelado con prueba de humo e
instalador como artefacto.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| "Núcleo desconectado" al abrir | Configuración → Aplicación → **Reiniciar núcleo**. Si persiste, mirá `%LOCALAPPDATA%\JARVIS\logs\core.log`. Otro programa puede estar usando el puerto 8765: cambialo en `jarvis.toml` (`[core] port`). |
| "Para conversar, guarda tu clave" | Falta la clave o no es válida: Configuración → Claude → Probar conexión. |
| El micrófono no se abre | Privacidad de Windows (ver Primer uso, paso 4) y que el modo de voz no esté en "Desactivada". |
| La primera orden por voz tarda | Se está descargando y cargando el modelo de Whisper; las siguientes son rápidas. Con poca CPU, elegí `base` o `tiny`. |
| No lee las respuestas | Configuración → Voz → Voz de JARVIS activada y "Leer las respuestas". Para más voces en español: Configuración de Windows → Hora e idioma → Voz → Agregar voces. |
| Memoria indica "búsqueda sólo por texto" | El modelo semántico no está disponible (el motivo aparece al lado, p. ej. sin internet en la primera descarga); se reintenta al reiniciar el núcleo. La búsqueda por texto sigue funcionando. |
