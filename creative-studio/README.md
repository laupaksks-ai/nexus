# Claude Creative Studio

Estudio de vídeo local que convierte una descripción en un anuncio terminado: guion y storyboard, planos 3D con movimientos de cámara, transiciones, textos y subtítulos animados, locución, música, efectos de sonido, mezcla y render final en 9:16, 16:9 y 1:1.

Todo funciona en tu PC y sin pagar nada. ElevenLabs es opcional y de pago: solo se usa si tú lo autorizas.

```
descripción ──► Claude Code ──► project.json ──► voz (Kokoro) ──► tiempos (Whisper)
                                                    │
     MP4 9:16 · 16:9 · 1:1 ◄── FFmpeg (NVENC) ◄── Remotion + Three.js ◄── música + SFX + mezcla −14 LUFS
                                                    ▲
                                       Blender (Cycles) para planos fotorrealistas
```

## Uso rápido

```bash
npm run ui                    # interfaz web → http://localhost:5178
npm run doctor                # comprueba herramientas, GPU y modelos
node pipeline/studio.mjs new "Anuncio de 25 s para mi tienda de bicis, energía y ciudad" --style high-energy --formats 9x16,1x1
node pipeline/studio.mjs build tecnolau                 # usa los formatos del proyecto
node pipeline/studio.mjs build tecnolau --formats 16x9 --blender   # regenera también el plano de Blender
npm run studio                # Remotion Studio, para ajustar el motor a mano
```

Los vídeos terminados salen en `exports/<proyecto>/`, junto con `report.json` (duración, sonoridad, pico real, códec y tiempo de render) y una hoja de contactos por formato.

Desde Claude Code basta con pedir "haz un anuncio de…": la skill `creative-studio` sabe recorrer todo el flujo.

## Interfaz web

- **Nuevo proyecto:** describes el vídeo y Claude Code escribe guion, locución, planos y transiciones (o, si no está instalado, una plantilla local).
- **Escenas:** editas locución, títulos, datos, cámara 3D, transición y duración de cada escena. Los cambios se guardan solos.
- **Estilo:** los 6 estilos, marca, colores, voz, tempo y subtítulos.
- **Recursos:** arrastras imágenes, vídeos o música. Una imagen o un vídeo se asigna a una escena, y un audio se usa como música.
- **Exportar:** eliges formatos y perfil de hardware, y sigues el progreso del render en vivo.
- **Vista previa:** el reproductor de Remotion muestra el 3D en tiempo real. Tras un render se oye la mezcla final con subtítulos sincronizados.

## Estilos

| Estilo | Carácter |
|---|---|
| Cinematic Premium | Luz anamórfica, travellings lentos, grano, tipografía serif, blancos cálidos |
| Futuristic Technology | Negro absoluto, luz roja y blanca, HUD, barridos, cortes con glitch |
| Minimalist Luxury | Marfil sobre negro, filetes finos, mucho aire, fundidos lentos, Bodoni |
| Realistic 3D | Iluminación de estudio, materiales físicos, planos Cycles de Blender |
| High Energy | Cortes al ritmo, whip pans, sacudida de cámara, tipografía condensada |
| Social Media Viral | Gancho en el primer segundo, subtítulos palabra a palabra, barra de progreso |

## Instalación en tu PC (Windows · Ryzen 5 5600GT · GTX 1660 Ti · 16 GB)

1. **Programas** (PowerShell):
   ```powershell
   winget install OpenJS.NodeJS.LTS Git.Git Gyan.FFmpeg BlenderFoundation.Blender astral-sh.uv
   ```
   El FFmpeg de Gyan incluye NVENC, y el Blender de blender.org trae OpenImageDenoise y CUDA/OptiX.
2. **Dependencias:**
   ```powershell
   cd creative-studio
   npm install
   uv venv --python 3.12 .venv
   uv pip install --python .venv\Scripts\python.exe -r requirements.txt
   ```
3. **Whisper en la GPU** (opcional; sin esto funciona en la CPU):
   ```powershell
   uv pip install --python .venv\Scripts\python.exe nvidia-cublas-cu12 "nvidia-cudnn-cu12==9.*"
   ```
4. **Modelos de voz** (en `models/`, unos 350 MB):
   - https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
   - https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin

   El modelo de Whisper `small` se descarga solo la primera vez, en `models/hf/`.
5. **GPU correcta:** el 5600GT tiene gráfica integrada. Abre Configuración de Windows → Sistema → Pantalla → Gráficos y pon en "Alto rendimiento" (GTX 1660 Ti) los programas `node.exe`, `blender.exe` y el Chrome que descarga Remotion (`node_modules\.remotion\chrome-headless-shell\...`).
6. Comprueba la instalación con `npm run doctor`. El perfil `auto` detecta la GTX 1660 Ti y aplica `profiles/pc-ryzen5-5600gt-gtx1660ti.json`:

   | Componente | Configuración |
   |---|---|
   | Remotion | 6 pestañas en paralelo, WebGL por ANGLE/D3D11 en la GPU |
   | Codificador | NVENC (`p6`, `hq`, `cq 19`) |
   | Whisper | CUDA |
   | Blender | Cycles en CUDA |

   Si NVENC falla, el pipeline pasa solo a x264.

No hace falta desactivar el antivirus ni dar permisos de administrador: todo vive dentro de la carpeta del proyecto. El servidor web solo escucha en `127.0.0.1`.

**Tiempos orientativos** para un anuncio de 25 s en 9:16:

| Equipo | Tiempo |
|---|---|
| Contenedor de pruebas, 4 vCPU sin GPU (medido) | 9 min |
| Tu PC con la GTX 1660 Ti (estimado, no medido) | ~2–4 min |

## Estructura

| Ruta | Qué es |
|---|---|
| `src/engine/Film.tsx` | Composición principal: 3D, textos, subtítulos, transiciones, FX y audio |
| `src/engine/three/` | Teléfono 3D (GLB de Blender), planos de cámara e iluminación |
| `src/engine/layers/` | FX, tipografía, subtítulos y transiciones |
| `src/styles/presets.ts` | Los 6 estilos (tipos, paleta, curvas, FX y vocabulario de transiciones) |
| `src/formats.ts`, `src/engine/layout.ts` | Formatos y maquetación por formato |
| `pipeline/studio.mjs` | Orquestador: `doctor`, `new` y `build` |
| `pipeline/voice.py` | Kokoro (voz) y alineado de palabras con Whisper |
| `pipeline/audio_synth.py` | Música procedural y diseño de sonido sincronizados con los cortes |
| `pipeline/blender/phone.py` | Modelo 3D procedural, exportación GLB y render Cycles |
| `pipeline/project.schema.md` | Contrato del `project.json` y reglas creativas para Claude |
| `server/`, `ui/` | Interfaz web (Express + Vite/React + Remotion Player) |
| `profiles/` | Perfiles de hardware |
| `tools/OpenMontage` | OpenMontage (no está en git; ver más abajo) |

## Herramientas relacionadas

- **Video Use** (`.claude/skills/video-use`): edita metraje existente conversando con Claude. Funciona sin ElevenLabs gracias a `helpers/transcribe_local.py`, que usa Whisper.
- **HyperFrames** (plugin `hyperframes`, `npx hyperframes`): gráficos animados en HTML. Desactiva la telemetría con `HYPERFRAMES_NO_TELEMETRY=1`.
- **OpenMontage:** clónalo en `tools/OpenMontage` y ejecuta `make setup` para tener sus pipelines de agentes.
- **ElevenLabs:** el MCP y las skills están instalados. Para usar voces de ElevenLabs hacen falta créditos de pago; la voz local por defecto es Kokoro.

## Licencias

Remotion es gratuito para personas y empresas de hasta 3 empleados; por encima de eso necesita licencia (skill `remotion-license`). Kokoro (Apache-2.0), faster-whisper (MIT), Three.js (MIT), Blender (GPL) y FFmpeg (LGPL/GPL) son libres.
