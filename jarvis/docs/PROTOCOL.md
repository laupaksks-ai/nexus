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
{ "type": "tool_result", "call_id": "…", "ok": true, "summary": "…" }
{ "type": "confirm_request", "request_id": "…", "tool": "…", "agent": "…",
  "description": "…", "input": { … }, "risk": "action" | "sensitive", "timeout_s": 120 }
{ "type": "confirm_closed", "request_id": "…" }   // respondida, vencida o cancelada
{ "type": "assistant_done", "conversation_id": "…", "stop_reason": "end_turn",
  "usage": { "input_tokens": 0, "output_tokens": 0 } }
{ "type": "error", "code": "not_configured" | "auth" | "rate_limit" | "network" | "api" | "refusal" | "max_rounds"
            | "busy" | "cancelled" | "bad_request" | "internal",
  "message": "…" }
```

Un único turno a la vez: si llega `user_message` mientras otro turno está activo, el
núcleo responde `error` con `code: "busy"`.
