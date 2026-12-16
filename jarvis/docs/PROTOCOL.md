# Protocolo interfaz ⇄ JARVIS CORE (v1)

El núcleo escucha en `http://127.0.0.1:<port>` (por defecto `8765`).
Toda ruta excepto `/api/health` exige el token de sesión:

- REST: cabecera `Authorization: Bearer <token>`
- WebSocket: `ws://127.0.0.1:<port>/ws?token=<token>`

El token lo genera la aplicación de escritorio en cada arranque y lo entrega al núcleo
en la variable de entorno `JARVIS_SESSION_TOKEN`.

## REST

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | `{status, version, protocol}` — sin token |
| GET | `/api/state` | estado: proveedor configurado, modelo, nivel, agentes |
| GET / PUT | `/api/settings` | ajustes de ejecución (modelo, esfuerzo, nivel, agentes, listas) |
| GET | `/api/models` | modelos disponibles según la API de Claude |
| GET | `/api/secrets/anthropic` | `{configured, source, secure_store}` (nunca la clave) |
| PUT | `/api/secrets/anthropic` | `{api_key}` → guarda en el almacén seguro |
| DELETE | `/api/secrets/anthropic` | borra la clave del almacén seguro |
| POST | `/api/secrets/anthropic/test` | valida la clave contra la API |
| GET | `/api/conversations` | lista de conversaciones |
| GET | `/api/conversations/{id}` | mensajes visibles de una conversación |
| DELETE | `/api/conversations/{id}` | elimina una conversación |
| GET | `/api/system` | CPU, memoria, discos, batería, procesos principales |
| GET | `/api/audit?limit=N` | registro de acciones |
| GET | `/api/usage` | consumo de tokens por modelo y por día |
| GET | `/api/memory?category=&q=` | recuerdos (con `q`: búsqueda híbrida), conteos por categoría y estado de la búsqueda semántica |
| POST | `/api/memory` | `{content, category, tags?, importance?, project?, expires_in_days?}` — 422 si parece un secreto |
| PUT / DELETE | `/api/memory/{id}` | corregir u olvidar un recuerdo |
| GET / POST | `/api/projects` | lista / crea o actualiza por nombre `{name, path?, description?, status?}` |
| DELETE | `/api/projects/{id}` | elimina el proyecto (tareas y recuerdos quedan sin proyecto) |
| GET | `/api/tasks?include_done=&project=` | tareas pendientes (o todas) |
| POST | `/api/tasks` | `{title, notes?, due?, priority?, project?}` (`due`: `AAAA-MM-DD[THH:MM]` hora local) |
| PUT / DELETE | `/api/tasks/{id}` | modificar (incluye `done`) o eliminar |
| GET / POST | `/api/routines` | rutinas (con la que corre ahora) / crear `{name, prompt, schedule, notify?, enabled?}` |
| PUT / DELETE | `/api/routines/{id}` | modificar, pausar (`enabled: false`) o eliminar (409 si está corriendo) |
| POST | `/api/routines/{id}/run` | ejecutar ahora (409 si JARVIS está ocupado) |
| GET | `/api/routines/runs?routine_id=&limit=` | historial de ejecuciones |
| GET | `/api/voice/status` | `{available, error, loaded, downloaded[], model, mode}` |
| POST | `/api/voice/transcribe?rate=16000` | cuerpo: PCM16 mono little-endian (o WAV), 0,2–60 s, máx. 4 MB → `{text, language, model, duration_s, elapsed_s}`; 413 grande, 422 audio inválido, 503 sin reconocimiento |
| GET | `/api/business/summary?period=today\|week\|month\|year` o `?from=&to=` | informe del negocio (importes en centavos) |
| GET / POST | `/api/business/transactions` | movimientos (`from`, `to`, `kind`) / registrar `{kind, amount, description, category?, client?, repair_id?, date?}` |
| POST | `/api/business/transactions/preview` | valida y devuelve el movimiento normalizado y su texto, sin guardar |
| DELETE | `/api/business/transactions/{id}` | elimina un movimiento |
| GET / POST / DELETE | `/api/business/clients[/{id}]` | clientes (`q`) / crear o actualizar por nombre / eliminar |
| GET / POST / DELETE | `/api/business/products[/{id}]` | productos (`low_only`) / crear o actualizar / eliminar |
| POST | `/api/business/products/{id}/stock` | `{delta, reason}` — nunca deja stock negativo |
| GET / POST / PUT | `/api/business/repairs[/{id}]` | reparaciones (`open_only`, `status`) / recibir / cambiar estado, presupuesto o notas |

Las rutas `/api/business/*` responden 409 si el módulo está desactivado.

Horarios (`schedule`, hora local): `{type:"once", at:"AAAA-MM-DDTHH:MM"}`,
`{type:"daily", time:"HH:MM", days:[0..6]}` (0 = lunes), `{type:"monthly", day:1..28,
time}` y `{type:"interval", minutes:15..10080}`.

Todos los cambios hechos desde la interfaz quedan en la auditoría.

## WebSocket

Mensajes JSON con campo `type`.

### Cliente → núcleo

```jsonc
{ "type": "user_message", "conversation_id": "…" | null, "text": "Buenos días, JARVIS" }
{ "type": "confirm_response", "request_id": "…", "approved": true }
{ "type": "stop" }
{ "type": "ping" }   // responde { "type": "pong" }
```

### Núcleo → cliente

```jsonc
{ "type": "hello", "protocol": 1, "state": { … } }
{ "type": "status", "state": "idle" | "thinking" | "acting" | "waiting_confirmation" }
{ "type": "conversation", "conversation_id": "…", "title": "…" }
{ "type": "assistant_delta", "conversation_id": "…", "text": "…" }
{ "type": "tool_call", "call_id": "…", "tool": "get_system_status", "agent": "system",
  "input": { … }, "decision": "allowed" | "confirm" | "denied" | "blocked", "reason": "…" }
{ "type": "tool_result", "call_id": "…", "ok": true, "summary": "…",
  "preview": "data:image/jpeg;base64,…",          // opcional: lo que JARVIS vio (capturas)
  "sources": [{ "url": "https://…", "title": "…" }] } // opcional: búsquedas web
{ "type": "confirm_request", "request_id": "…", "tool": "…", "agent": "…",
  "description": "…", "input": { … }, "risk": "action" | "sensitive", "timeout_s": 120 }
{ "type": "confirm_closed", "request_id": "…" }   // respondida, vencida o cancelada
{ "type": "assistant_done", "conversation_id": "…", "stop_reason": "end_turn",
  "usage": { "input_tokens": 0, "output_tokens": 0 },
  "sources": [{ "url": "https://…", "title": "…" }] }  // fuentes citadas en el turno
{ "type": "error", "code": "not_configured" | "auth" | "rate_limit" | "network" | "api" | "refusal" | "max_rounds"
            | "busy" | "cancelled" | "bad_request" | "internal",
  "message": "…" }
```

**Rutinas en segundo plano**: los eventos de un turno de rutina llegan a todas las
interfaces con `"background": true, "routine": "<nombre>"`; no pertenecen al chat
abierto. Cualquier interfaz puede responder sus `confirm_request` o detenerlo con
`stop`. Además:

```jsonc
{ "type": "routine_run", "notify": true,
  "run": { "id": 1, "routine": "Resumen", "trigger": "schedule" | "manual",
           "status": "done" | "error" | "cancelled" | "refused" | "skipped",
           "summary": "…", "conversation_id": "…", "started_at": "…", "finished_at": "…" } }
{ "type": "notification", "kind": "task", "title": "Recordatorio", "body": "Pagar la luz", "task_id": 3 }
```

Un único turno a la vez: si llega `user_message` mientras otro turno está activo, el
núcleo responde `error` con `code: "busy"`.
