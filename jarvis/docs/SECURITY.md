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

## Parada inmediata

El botón **Detener** (y el mensaje `stop` del protocolo) cancela el turno en curso:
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
- La memoria (Fase 5) rechaza guardar contraseñas, tokens y números de tarjeta.

## Superficie de red

- El núcleo escucha sólo en `127.0.0.1`.
- Token aleatorio por lanzamiento en todas las rutas salvo `/api/health`.
- CORS cerrado: sólo el origen de la interfaz de escritorio.
