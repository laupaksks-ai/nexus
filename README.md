# VETGUARD — Animal Health Intelligence

VETGUARD es una plataforma web (PWA) para la gestión sanitaria animal: caballos, bovinos, perros, gatos, ovinos, caprinos y cualquier especie que la organización configure. Reúne el registro de animales con su historial completo, inspecciones de campo, casos sanitarios, calendario y protocolos, alertas, mapa por zonas, bioseguridad, informes PDF verificables, trabajo sin conexión y **VETGUARD Intelligence**, una orientación con IA que **no reemplaza al veterinario**.

> VETGUARD no diagnostica ni indica medicamentos, dosis ni tratamientos. La IA ordena lo observado, propone hipótesis orientativas, riesgos y medidas preventivas, e indica cuándo hace falta un veterinario. Las reglas clínicas de alerta y los protocolos solo se activan con la revisión registrada de un profesional.

---

## Índice

1. [Funcionalidades](#funcionalidades)
2. [Stack](#stack)
3. [Arquitectura](#arquitectura)
4. [Seguridad, trazabilidad y protección de datos](#seguridad-trazabilidad-y-protección-de-datos)
5. [Instalación local](#instalación-local)
6. [Configurar Supabase](#configurar-supabase)
7. [Variables de entorno](#variables-de-entorno)
8. [Configurar VETGUARD Intelligence (Claude)](#configurar-vetguard-intelligence-claude)
9. [Despliegue](#despliegue)
10. [Modo sin conexión](#modo-sin-conexión)
11. [Tests](#tests)
12. [Datos de demostración](#datos-de-demostración)
13. [Limitaciones conocidas](#limitaciones-conocidas)

---

## Funcionalidades

| Módulo | Qué hace |
| --- | --- |
| **Panel** | Indicadores calculados en la base: animales por estado, casos abiertos, alertas por nivel, tareas vencidas, inspecciones recientes y tendencias. |
| **Animales** | Alta, edición, baja con motivo (nunca se borra el historial), búsqueda y filtros, exportación CSV, detección de duplicados (caravana, chip, nombre). Ficha con 9 pestañas: resumen, sanidad, inspecciones, casos, observaciones, tareas, adjuntos, IA e historial. |
| **Inspecciones y jornadas** | Formulario móvil individual, grupal o de bioseguridad (checklist con puntaje), dictado por voz, fotos, GPS opcional, jornadas de recorrida con varios animales y comparación con la inspección anterior. Detecta signos de alarma y pide prioridad veterinaria sin bloquear el registro. |
| **Casos sanitarios** | Registro de incidentes y brotes, severidad, zoonosis, aviso al veterinario, asignación, bitácora inmutable y adjuntos. Código de caso único por organización. |
| **VETGUARD Intelligence** | Análisis con la API de Claude a partir de texto, voz (dictado) e imágenes. Separa signos observados, hipótesis orientativas, riesgos, medidas preventivas y de bioseguridad, y cuándo consultar al veterinario. Puede crear un caso o un informe PDF desde el análisis. |
| **Alertas** | Niveles Crítica, Alta, Moderada e Informativa. Reglas operativas (vencimientos, casos críticos, brotes registrados) y reglas clínicas que vienen desactivadas y requieren revisión veterinaria registrada para activarse. Alertas manuales. |
| **Calendario y protocolos** | Vistas de día, semana y mes, más vencidas. Tareas del equipo, reprogramación y cierre con notas. Protocolos sanitarios que generan tareas solo después de ser validados por un profesional. |
| **Escaneo e identificación** | QR por animal (token aleatorio, sin datos), lectura con la cámara, lectura de caravanas por foto (OCR con IA) y búsqueda unificada. |
| **Mapa sanitario** | Agrupado por zona. Los roles de consulta ven solo zonas aproximadas (redondeo a 0,1° con radio de 12 km); las ubicaciones precisas son para roles operativos. |
| **Bioseguridad** | Biblioteca de medidas por tema, checklist estandarizado y puntaje por establecimiento con los fallos más frecuentes. |
| **Estadísticas** | Por especie, mensual, severidad, signos más frecuentes, animales recurrentes, establecimientos, brotes, inspectores y tiempo de resolución. |
| **Informes PDF** | Ficha del animal, inspección, caso, análisis de IA, establecimiento, período, vacunación y bioseguridad. Con fecha, responsable, código de verificación, espacio para observaciones y firma. |
| **Sin conexión** | Copia de trabajo en IndexedDB, registro de inspecciones, observaciones y casos con fotos, sincronización idempotente y resolución de conflictos. |
| **Administración** | Organizaciones múltiples, roles, invitaciones, especies, reglas de alerta, protocolos, auditoría y respaldo completo en JSON. |

### Roles

| Rol | Puede |
| --- | --- |
| **Administrador** | Todo: equipo, organización, reglas clínicas (con revisión), validación de protocolos, eliminación definitiva de fichas sin historial. |
| **Supervisor** | Gestiona establecimientos, especies, protocolos (borrador), bajas, anulaciones con motivo, auditoría, exportación y respaldo. |
| **Inspector** | Registra animales, inspecciones, actuaciones, observaciones, casos, fotos y tareas. Usa la IA. Ve ubicaciones precisas. |
| **Consulta** | Solo lectura de fichas, informes y estadísticas. Ve ubicaciones aproximadas. |

Los permisos se aplican dos veces: en el servidor (`src/lib/auth/permissions.ts`) y en la base de datos con Row Level Security.

---

## Stack

- **Next.js 16** (App Router, Server Components, Server Actions, `proxy.ts`), **React 19**, **TypeScript** estricto.
- **Tailwind CSS 4** con componentes Radix; interfaz oscura (azul noche y grafito con detalles esmeralda), mobile-first.
- **Supabase**: Postgres, Auth, Storage privado, RLS, funciones `security definer` y triggers de auditoría.
- **Claude API** (`@anthropic-ai/sdk`) con salida estructurada validada con Zod.
- **IndexedDB** (`idb`) y **Service Worker** propio para el modo sin conexión.
- **@react-pdf/renderer** para informes, **Recharts** para gráficos, **Leaflet** para el mapa, **qrcode** para etiquetas.
- **Vitest** para tests unitarios y de base de datos (RLS real sobre Postgres).

---

## Arquitectura

```
src/
  app/
    (app)/            pantallas autenticadas (panel, animales, inspecciones, casos, …)
    (auth)/           login, registro, recuperación
    (print)/          etiquetas QR imprimibles
    api/              route handlers: IA, OCR, informes PDF, sincronización, exportaciones, adjuntos
    q/[token]         resolución de QR (exige sesión y pertenencia)
    offline/          página de reserva sin conexión
  components/         UI, layout, gráficos, mapa, PWA
  lib/                auth y permisos, validación (Zod), etiquetas, fechas, IA (filtros), offline
  modules/            componentes y server actions por dominio
  server/             acceso a datos solo-servidor: registros, adjuntos, IA, informes
supabase/migrations/  esquema, RLS, auditoría, alertas, demo, estadísticas
public/sw.js          service worker
tests/                unit (lógica clínica, seguridad, PDF, offline) y db (RLS)
```

- **Multiorganización.** Todas las tablas llevan `org_id`. La organización activa se elige con una cookie, pero siempre se valida contra las membresías del usuario (una cookie falsificada no da acceso a nada).
- **Historial inmutable.** Actuaciones, inspecciones, observaciones y casos no se borran: se **anulan con motivo** (`voided_at`, `void_reason`) y la corrección queda auditada. Los animales se dan de baja (`archived_at`); solo un administrador puede eliminar definitivamente una ficha **sin historial**. Las tablas de actuaciones no tienen permiso de borrado, los registros anulados son inmutables (trigger) y todo cambio queda en la auditoría con el valor anterior, así que ninguna modificación borra el historial en silencio.
- **Auditoría.** Triggers registran altas, cambios (con el antes y el después) y anulaciones en `audit_logs`. Los eventos de aplicación (informes, exportaciones, respaldos, IA, sincronización) también se registran.
- **Idempotencia.** Cada registro de campo lleva `client_uuid`: reenviar el mismo registro devuelve el existente en lugar de duplicarlo.

---

## Seguridad, trazabilidad y protección de datos

- **RLS en todas las tablas**, con funciones auxiliares `is_org_member` / `has_org_role`. La suite `tests/db` verifica que un usuario ajeno no lea ni escriba datos de otra organización.
- **Storage privado** (`vetguard`): rutas por organización, URLs firmadas de corta duración, validación del tipo real del archivo por su firma (no por la extensión), límite de 8 MB.
- **Confirmación** antes de toda baja, anulación o descarte.
- **QR sin datos:** contiene solo un token aleatorio y rotable. Escanearlo exige iniciar sesión y pertenecer a la organización.
- **Ubicaciones:** el mapa no muestra ubicaciones precisas al rol Consulta. *Nota:* la RLS permite a cualquier miembro leer las coordenadas de los establecimientos de su organización; si necesitás ocultarlas también a nivel de base, mové las coordenadas a una tabla con política solo para roles operativos.
- **IA:** límite diario por organización (`AI_DAILY_LIMIT`), imágenes validadas, filtro determinista que elimina cualquier mención a fármacos, dosis o pautas, y un piso de urgencia: si el texto describe signos de alarma, la urgencia nunca baja aunque el modelo diga otra cosa.
- **Informes PDF verificables:** cada informe recibe un código que se guarda en la auditoría con la huella SHA-256 del archivo; en *Informes → Verificar* se comprueba su autenticidad.
- **Respaldo:** *Configuración → Respaldo* descarga un JSON completo (incluye registros anulados y auditoría) y registra su SHA-256. Además, usá las copias automáticas de Supabase (y PITR si tu plan lo incluye).
- **Datos personales:** los datos de propietarios solo se ven en la ficha; la copia sin conexión no los incluye y se borra del dispositivo al cerrar sesión.

---

## Instalación local

Requisitos: **Node.js 22 o superior**, npm y un proyecto de Supabase (en la nube o local con la CLI de Supabase).

```bash
git clone <este repositorio> vetguard
cd vetguard
npm install
cp .env.example .env.local   # completá las variables (ver abajo)
npm run dev                  # http://localhost:3000
```

Si faltan las variables de Supabase, la app muestra la pantalla **/setup** con los pasos pendientes en lugar de fallar.

Comandos útiles:

```bash
npm run typecheck   # tipos de rutas + TypeScript
npm run lint        # ESLint
npm test            # tests unitarios
npm run test:db     # tests de RLS contra un Postgres descartable
npm run build       # compilación de producción
```

---

## Configurar Supabase

1. Creá un proyecto en [supabase.com](https://supabase.com) y copiá la **Project URL** y la **anon public key** (*Project Settings → API*) a `.env.local`.
2. Aplicá las migraciones **en orden**. Con la CLI de Supabase:

   ```bash
   supabase link --project-ref <tu-proyecto>
   supabase db push
   ```

   o pegando cada archivo de `supabase/migrations/` (del `000001` al `000009`) en el *SQL Editor*.
3. La migración `000006_org_storage.sql` crea el bucket **privado** `vetguard` con sus políticas. Verificá en *Storage* que exista y que **no** sea público.
4. En *Authentication → URL Configuration* configurá:
   - **Site URL:** la URL pública de la app (por ejemplo `https://vetguard.example.org`).
   - **Redirect URLs:** `https://<tu-dominio>/auth/callback` y `http://localhost:3000/auth/callback`.
5. (Recomendado) En *Authentication → Providers → Email* dejá activada la confirmación por correo y configurá un SMTP propio para producción.

No hace falta la *service role key*: toda la app funciona con la clave anónima y RLS.

---

## Variables de entorno

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Sí | URL del proyecto de Supabase. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sí | Clave anónima (pública) de Supabase. |
| `NEXT_PUBLIC_APP_URL` | Recomendada | URL pública de la app. Se usa en los QR y en los enlaces de invitación. Si falta, se toma del host de la solicitud. |
| `ANTHROPIC_API_KEY` | Para la IA | Clave de la API de Claude (en desarrollo local alcanza con `ant auth login`). Sin credenciales, VETGUARD Intelligence y el OCR de caravanas se muestran como "no configurados" y el resto funciona igual. |
| `ANTHROPIC_MODEL` | No | Modelo a usar. Por defecto `claude-opus-5-5`. |
| `GEMINI_API_KEY` | No | Alternativa gratuita **solo para pruebas** (Google Gemini). Se usa únicamente si no hay credenciales de Claude. |
| `GEMINI_MODEL` | No | Modelo de Gemini. Por defecto `gemini-flash-latest`. |
| `AI_DAILY_LIMIT` | No | Consultas de IA por organización y por día. Por defecto `100`. |
| `TEST_DATABASE_URL` | Solo tests | Postgres descartable para `npm run test:db`. |

Las variables `NEXT_PUBLIC_*` llegan al navegador: **nunca** pongas claves privadas en ellas. No hay claves de ejemplo reales en el repositorio.

---

## Configurar VETGUARD Intelligence (Claude)

1. Creá una clave en la [Claude Console](https://console.anthropic.com/) y cargala como `ANTHROPIC_API_KEY` (en `.env.local` o en las variables del servidor de producción). Para desarrollo local también podés iniciar sesión con la CLI de Anthropic:

   ```bash
   ant auth login   # o definí ANTHROPIC_API_KEY
   ```

2. Reiniciá el servidor. La pantalla *VETGUARD Intelligence* deja de mostrar el aviso de "no configurado".

Detalles de la integración (`src/server/intelligence.ts`):

- Usa salida estructurada validada con Zod; si la respuesta no cumple el esquema, se informa el error y no se inventa nada.
- **Fallback del lado del servidor activado:** las solicitudes incluyen la beta `server-side-fallback-2026-07-01` con `fallbacks: "default"`, de modo que si el modelo principal rechaza una solicitud por sus clasificadores de seguridad, la API reintenta automáticamente con un modelo alternativo. Si igualmente se rechaza (`stop_reason: "refusal"`), la app lo informa con un mensaje claro.
- Errores de autenticación, límite de uso o sobrecarga se traducen a mensajes en español; nunca se muestran claves ni detalles internos.
- Sin conexión la IA **no está disponible** y la interfaz lo dice explícitamente.

### Alternativa gratuita para pruebas (Google Gemini)

Si no hay credenciales de Claude pero sí `GEMINI_API_KEY` (clave gratuita en [Google AI Studio](https://aistudio.google.com/apikey)), Intelligence y el OCR de caravanas usan Gemini por REST, con el mismo mensaje de sistema, el mismo esquema (validado con Zod) y los mismos filtros (sin medicamentos, piso de urgencia por signos de alarma). La pantalla muestra un aviso de "modo de prueba".

- En el plan gratuito Google puede usar el contenido enviado para mejorar sus productos: **no usar con datos reales** de clientes ni de personas.
- Tiene límites de consultas por minuto y por día; al superarlos, la app lo informa.
- Si se configura `ANTHROPIC_API_KEY`, Claude pasa a ser el proveedor automáticamente.

---

## Despliegue

Cualquier hosting compatible con Next.js 16 (Node.js) sirve. En Vercel:

1. Importá el repositorio.
2. Cargá las variables de entorno de la tabla anterior en *Settings → Environment Variables* (las `NEXT_PUBLIC_*` deben existir **al compilar**).
3. Desplegá. Agregá el dominio final a las *Redirect URLs* de Supabase y a `NEXT_PUBLIC_APP_URL`.

El análisis con IA puede tardar: la ruta `/api/intelligence/analyze` declara `maxDuration = 180` segundos.

---

## Modo sin conexión

- **Antes de salir al campo:** *Modo campo → Descargar copia de trabajo*. Se guardan en el dispositivo los animales activos (sin datos de propietarios ni coordenadas) y las pantallas de campo.
- **Sin señal:** se puede identificar animales (lista, búsqueda o QR), ver su resumen, registrar inspecciones, casos y observaciones con fotos. Todo queda en la cola de **pendientes**.
- **Al volver la conexión** la cola se envía sola (o con *Sincronizar*). El servidor es idempotente por `client_uuid`, así que reintentar nunca duplica.
- **Conflictos:** si un animal fue dado de baja mientras se trabajaba sin conexión, el registro queda retenido como *Conflicto* y la persona decide **Enviar igual** o **Descartar** (con confirmación). Nada se descarta solo.
- **Al cerrar sesión** se borra la copia de trabajo y las pantallas guardadas; los registros pendientes se conservan para no perder trabajo.
- El service worker (`public/sw.js`) solo se registra en producción (`npm run build && npm start`), nunca guarda respuestas de la API y muestra `/offline` cuando una pantalla no está disponible.

---

## Tests

```bash
npm test                 # lógica clínica, filtros de IA, seguridad, PDF y cola offline
npm run test:db          # RLS, auditoría, anulaciones, alertas y estadísticas sobre Postgres real
```

`npm run test:db` necesita un Postgres 15+ descartable en `TEST_DATABASE_URL`; la suite crea y borra su propia base, carga un *shim* mínimo de Supabase (`auth.uid()`, roles) y aplica todas las migraciones.

---

## Datos de demostración

Desde el onboarding se puede crear una **organización de demostración**. Todos sus datos son **ficticios** (nombres, establecimientos, coordenadas, profesionales y matrículas inventados), la organización queda marcada como demo en la interfaz y los PDF llevan la marca de agua "DATOS FICTICIOS". Se puede eliminar en cualquier momento desde *Configuración*.

---

## Limitaciones conocidas

- La IA es **orientativa**: no diagnostica ni reemplaza la consulta veterinaria, y puede equivocarse. Los análisis quedan guardados con su aviso.
- El OCR de caravanas depende de la calidad de la foto; siempre se confirma el animal antes de usarlo.
- La lectura de QR con la cámara usa `BarcodeDetector` (Chrome/Android, Safari reciente). Donde no exista, se puede buscar manualmente o leer la caravana por foto.
- El dictado por voz usa la Web Speech API del navegador; su disponibilidad depende del navegador.
- Las reglas clínicas de alerta y los protocolos vienen **desactivados** hasta que un profesional registre su revisión (nombre, matrícula y conformidad). Cambiar sus parámetros invalida la revisión.
- El respaldo JSON no incluye los binarios de Storage; respaldalos desde Supabase.
