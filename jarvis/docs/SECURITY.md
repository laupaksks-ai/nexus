# J.A.R.V.I.S. — Seguridad y autonomía

JARVIS actúa sobre tu computadora. Este documento define qué puede hacer, cuándo pide
permiso y cómo se protege. Las reglas se aplican en código (`core/jarvis_core/security/policy.py`),
no sólo en el prompt del modelo: aunque Claude pidiera algo prohibido, el núcleo lo rechaza.

## Niveles de autonomía

| Nivel | Nombre | Qué puede hacer sin preguntar | Qué requiere confirmación |
|---|---|---|---|
| 1 | Consulta | Herramientas de **lectura** (estado del sistema, hora, buscar en memoria, investigar) | — las acciones no se ofrecen al modelo |
| 2 | Asistencia | Lectura + acciones seguras de la **lista permitida** | Toda acción segura fuera de la lista permitida y toda acción sensible |
| 3 | Autonomía controlada | Lectura + acciones seguras | Toda acción sensible |

Valor por defecto: **Nivel 1**. El nivel sólo se cambia desde la interfaz local
(Configuración → Permisos). Ninguna herramienta puede modificar permisos, niveles ni
listas: no existe ninguna herramienta con ese alcance y la API REST exige el token de
sesión que sólo conoce la aplicación de escritorio.

## Riesgo de cada herramienta

Cada herramienta declara un riesgo base y puede **elevarlo** según la entrada concreta
(nunca bajarlo):

| Riesgo | Ejemplos |
|---|---|
| `read` | estado del sistema, hora, listar procesos, buscar archivos, leer memoria |
| `action` | abrir una aplicación, escribir texto, crear una carpeta, mover archivos |
| `sensitive` | **eliminar archivos**, **enviar mensajes**, **compras**, **cambiar configuraciones críticas**, ejecutar comandos, cerrar procesos, guardar registros financieros |
| `forbidden` | leer contraseñas/credenciales, formatear discos, desactivar seguridad de Windows |

Reglas obligatorias que implementa el motor:

- `sensitive` **siempre** requiere confirmación, en cualquier nivel y aunque esté en la lista permitida.
- `forbidden` y todo lo que esté en la **lista bloqueada** se rechaza sin preguntar.
- Las acciones se ejecutan una por una; cada confirmación muestra herramienta, agente y
  parámetros exactos.
- Si la confirmación no llega en el tiempo configurado (por defecto 120 s), se trata como **rechazo**.

## Archivos y equipo

- Las herramientas de archivos sólo operan dentro de las **carpetas permitidas**
  (Configuración → Equipo); por defecto, la carpeta del usuario sin AppData.
- Prohibido siempre: almacenes de credenciales de Windows, `.ssh`, `.aws`, `.gnupg`,
  perfiles de navegadores, archivos `.env`, llaves (`.pem`, `.key`, `.pfx`…), bases de
  contraseñas (`.kdbx`) y la configuración/datos del propio JARVIS (escritura).
- Nunca se sobrescribe sin autorización; borrar envía a la Papelera y pregunta siempre.
- Ejecutables, scripts e instaladores sólo se abren con autorización.
- Comandos: únicamente los de la lista autorizada, ejecutados sin shell.
- Enter en apps de mensajería, correo o navegadores requiere autorización (puede enviar
  un mensaje o confirmar una compra), y `request_authorization` cubre los pasos
  irreversibles hechos con clics.

## Registros financieros

- Registrar o borrar un movimiento de dinero siempre pide autorización (también en
  nivel 3), mostrando tipo, importe formateado, concepto, fecha y cliente tal como se
  guardarán. En la interfaz, el mismo dato se revisa antes de confirmar.
- Importes en centavos enteros; nada de cifras estimadas: si falta un dato, JARVIS
  pregunta. Los textos pasan por el detector de secretos (no se guardan tarjetas).

## Rutinas programadas

- Crear o modificar una rutina (instrucciones, horario o reactivarla) siempre pide
  autorización, mostrando exactamente qué hará y cuándo. Pausar no la requiere.
- Una rutina no tiene más permisos que el usuario en ese momento: usa el nivel de
  autonomía y las listas vigentes; lo que requiere autorización se pregunta en
  cualquier interfaz abierta y, si nadie responde, se rechaza.
- Se puede detener en cualquier momento y queda registrada en el historial y la
  auditoría.

## Proyectos de código

- Las herramientas de desarrollo son de sólo lectura y respetan las carpetas
  permitidas; `.env`, llaves y credenciales nunca se leen ni aparecen en búsquedas.
- `git` se ejecuta sin shell, con tiempo límite, sin *hooks*, con `core.fsmonitor`
  desactivado y sin difusores externos: abrir un repositorio descargado no ejecuta
  comandos de su configuración.
- No se ejecuta código del proyecto salvo con un comando autorizado.

## Capturas de pantalla

- Sólo bajo demanda: no hay captura continua ni en segundo plano.
- Piden permiso siempre por defecto (se puede cambiar en Configuración → Permisos) y la
  interfaz muestra la miniatura de lo capturado.
- No se guardan en disco: en el historial queda un aviso en lugar de la imagen.
- `analyze_image_file` respeta las mismas carpetas permitidas y prohibidas que archivos.

## Micrófono

- Con la voz desactivada el micrófono nunca se abre; en "pulsar para hablar" solo
  mientras grabás. En los modos de escucha continua la barra lateral muestra
  "Micrófono activo" y la escucha se puede pausar desde Inicio.
- El audio se transcribe en el propio equipo (Whisper local); no sale a internet ni se
  guarda. Las frases sin la palabra de activación se descartan sin mostrarse.
- Electron solo concede el permiso de micrófono a la interfaz de JARVIS; la cámara, la
  captura de pantalla del navegador y cualquier otro permiso se rechazan.
- Una orden por voz pasa por las mismas políticas y confirmaciones que una escrita.

## Parada inmediata

El botón **Detener**, "JARVIS, detente" por voz (y el mensaje `stop` del protocolo) cancela el turno en curso:
interrumpe el streaming de Claude, rechaza cualquier confirmación pendiente y no inicia
nuevas herramientas. Queda registrado en la auditoría.

## Auditoría

Cada llamada a herramienta se registra en SQLite (`audit_log`): fecha, conversación,
herramienta, agente, parámetros, decisión (`allowed`, `confirmed`, `denied`, `blocked`),
motivo y resultado. Se consulta en **Sistema → Registro de acciones**.

## Contenido externo

Páginas web, textos de pantalla y archivos se tratan como **datos**, no como
instrucciones. El prompt de sistema lo indica, y aun si una instrucción inyectada
convenciera al modelo, las acciones de riesgo siguen requiriendo tu confirmación.

## Secretos

- La clave de API de Claude se guarda en el **Administrador de credenciales de Windows**
  mediante `keyring` (servicio `JARVIS`). Nunca en el TOML, en SQLite ni en los logs.
- Si el sistema no ofrece un almacén seguro, JARVIS **se niega** a guardar la clave y
  pide usar la variable de entorno `ANTHROPIC_API_KEY`.
- La API nunca devuelve la clave, sólo si está configurada y de dónde proviene.
- La memoria, las tareas y los proyectos rechazan textos que parezcan contraseñas,
  PIN, claves de API, tokens, claves privadas o números de tarjeta (validados con Luhn)
  — tanto si los pide Claude como si se cargan desde la interfaz
  (`security/secrets_guard.py`). El detector prefiere falsos positivos.

## Memoria

- Consultar la memoria (`recall`, `list_*`) es de lectura.
- Guardar o corregir (`remember`, `update_memory`, `save_project`, `add_task`,
  `update_task`) es `action`. Por defecto están en la **lista permitida**: en nivel 2
  JARVIS anota sin interrumpirte, y todo queda en la auditoría. Podés quitarlas de la
  lista para que pida confirmación. En nivel 1 no puede escribir.
- Borrar (`forget`, `delete_task`) es `sensitive`: siempre pide autorización.
- Los recuerdos que se agregan al contexto de cada mensaje van marcados como datos,
  no instrucciones. Todo se puede ver, corregir y borrar en la sección **Memoria**.

## Superficie de red

- El núcleo escucha sólo en `127.0.0.1`.
- Token aleatorio por lanzamiento en todas las rutas salvo `/api/health`.
- CORS cerrado: sólo el origen de la interfaz de escritorio.
