# Integraciones

## WhatsApp Business (Cloud API de Meta) y automatizaciones

NEXUS envía los avisos a clientes desde el **número de WhatsApp Business de cada negocio**, con la API oficial de Meta (WhatsApp Cloud API). No simula envíos. Si falta algo, la pantalla lo muestra como **no configurado** y no se encola ningún mensaje.

### Cómo funciona

1. Cuando una orden cambia de estado, la base de datos revisa las reglas activas del negocio y **encola** un mensaje por regla. La tabla es `automation_jobs` y cada mensaje lleva una clave de idempotencia única. Lo hace un trigger sobre `repair_status_history`.
2. La **cola** la procesa:
   - `/api/cron/automations`, cada 15 minutos (programado en `vercel.json`);
   - y además, justo después de cambiar el estado o de crear la orden, cuando el servidor ya tiene las claves configuradas. Este segundo envío es inmediato pero solo de "mejor esfuerzo".
3. El worker toma los trabajos con `FOR UPDATE SKIP LOCKED`, de modo que dos workers no envían el mismo mensaje. Con los datos reales de la orden arma el texto y lo envía.
4. **Reintentos:** si WhatsApp no responde o hay un límite de envío, el trabajo vuelve a la cola con esperas de 1 min, 5 min, 30 min, 2 h y 6 h. Al agotar los intentos queda como **Falló** y los administradores reciben una notificación.
5. **Errores definitivos:** un número sin WhatsApp, la ventana de 24 h vencida o un token inválido no se reintentan. Con un token inválido, además, la cuenta queda marcada **con error**.
6. **Estado de entrega:** el webhook de Meta informa enviado, entregado, leído o no entregado. Se valida la firma `X-Hub-Signature-256` y se ve en **Automatizaciones → Mensajes**.
7. **Reglas programadas:** "equipo listo sin retirar hace N días" y "garantía que vence en N días" se revisan en cada ejecución del worker. Cada orden o garantía recibe un solo aviso por regla.

**A quién no se le escribe:**

- clientes con preferencia de contacto **"No contactar"**;
- clientes archivados;
- clientes sin un celular válido;
- clientes de negocios sin suscripción vigente.

### 1. Variables del servidor (una vez por instalación)

| Variable | Para qué | Cómo obtenerla |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker y webhook: no hay un usuario. Las funciones que usa solo las puede ejecutar `service_role`. | Supabase → Project Settings → API → `service_role`. **Nunca** en una variable `NEXT_PUBLIC_*`. |
| `NEXUS_ENCRYPTION_KEY` | Cifra (AES-256-GCM) el token de WhatsApp de cada negocio antes de guardarlo. | `openssl rand -base64 32`. Si la cambiás, cada negocio tiene que volver a cargar su token. |
| `CRON_SECRET` | Protege `/api/cron/automations`. | `openssl rand -hex 32`. Vercel lo envía solo si la variable existe en el proyecto. |
| `WHATSAPP_APP_SECRET` | Verificar la firma de los webhooks. | Meta for Developers → tu app → Configuración → Básica → Clave secreta. |
| `WHATSAPP_VERIFY_TOKEN` | Verificación inicial del webhook. | Lo inventás vos: `openssl rand -hex 24`. |
| `WHATSAPP_GRAPH_VERSION` | Opcional. Versión de la Graph API (por defecto `v23.0`). | Meta for Developers → Changelog. |

En Vercel: Project → Settings → Environment Variables. En local: `.env.local` (ver `.env.example`).

### 2. Programar el worker

`vercel.json` define la tarea `automations`: llama a `/api/cron/automations` cada 15 minutos, que es el mínimo del plan Hobby. En Pro se puede bajar a `*/5 * * * *`.

Fuera de Vercel sirve cualquier programador (cron del sistema, cron-job.org, pg_cron + pg_net de Supabase) que haga:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://TU-DOMINIO/api/cron/automations
```

Respuesta de ejemplo: `{"ok":true,"scheduled":0,"claimed":3,"sent":3,"retried":0,"failed":0,"skipped":0}`.

### 3. App de Meta y webhook (una vez por instalación)

1. En [developers.facebook.com](https://developers.facebook.com) creá una app de tipo **Business** y agregale el producto **WhatsApp**.
2. En WhatsApp → Configuración → Webhook:
   - **URL de devolución de llamada:** `https://TU-DOMINIO/api/webhooks/whatsapp`
   - **Token de verificación:** el valor de `WHATSAPP_VERIFY_TOKEN`
   - Suscribite al campo **messages**.

Sin el webhook los envíos funcionan igual, pero los mensajes quedan como "Enviado" y nunca pasan a "Entregado" ni "Leído".

### 4. Conectar el número de cada negocio

Cada negocio, desde **Configuración → WhatsApp** (rol Propietario o Administrador):

1. En Meta Business Suite, agregá el número del negocio a la cuenta de WhatsApp Business de la app y verificalo.
2. Creá un **usuario del sistema** con permiso `whatsapp_business_messaging` y generá un **token permanente**.
3. Copiá el **Phone number ID**: WhatsApp → Configuración de la API.
4. Pegá el Phone number ID y el token en NEXUS y tocá **Verificar y conectar**. El servidor consulta la API real de Meta:
   - si responde con el número, la cuenta queda **Conectada**;
   - si no, no se guarda nada y se muestra el error de Meta.

El token se guarda cifrado. Ningún usuario puede leerlo, ni siquiera el propietario: la columna no tiene permiso de lectura para usuarios.

### 5. La regla de las 24 horas (importante)

WhatsApp solo deja enviar **texto libre** si el cliente escribió al número en las últimas 24 horas. Para avisar en cualquier momento, como "tu equipo está listo", Meta exige **plantillas aprobadas**:

1. En WhatsApp Manager → Plantillas de mensajes, creá una plantilla de categoría **Utilidad** con el mismo texto, usando `{{1}}`, `{{2}}`… en el orden en que aparecen las variables en NEXUS.
   - Ejemplo: `Hola {{cliente}}, tu {{equipo}} está listo` se escribe en Meta como `Hola {{1}}, tu {{2}} está listo`.
2. Cuando Meta la apruebe, en NEXUS → Automatizaciones → Plantillas → editar → "Plantilla aprobada de Meta", escribí su nombre (por ejemplo `orden_lista`) y su idioma (`es_AR`).

Sin plantilla aprobada, un aviso fuera de la ventana de 24 h queda como **Falló**, con el motivo explicado. No se reintenta.

### Variables de las plantillas

`{{cliente}}` (solo el nombre de pila), `{{negocio}}`, `{{telefono_negocio}}`, `{{direccion_negocio}}`, `{{orden}}`, `{{equipo}}`, `{{estado}}`, `{{presupuesto}}`, `{{total}}`, `{{saldo}}`, `{{fecha_estimada}}`, `{{garantia_hasta}}`, `{{enlace}}`.

`{{enlace}}` genera un enlace nuevo al **portal del cliente** que vence a los 60 días. Las variables desconocidas se rechazan al guardar, tanto en el formulario como en la base.

## Portal del cliente

- Enlace privado por orden: `/portal/<token>`.
  - El token es aleatorio (~244 bits). La base guarda solo su hash SHA-256.
  - Vence (entre 1 y 180 días) y se puede revocar desde la orden.
- Se crea desde la orden (Seguimiento del cliente → Crear enlace), que permite copiarlo o abrir WhatsApp con el texto listo, o automáticamente con `{{enlace}}`.
- **Qué muestra:**
  - estado y avance;
  - historial (solo los estados, sin notas);
  - entrega estimada;
  - presupuesto, total, pagado y saldo;
  - garantía;
  - datos de contacto del negocio.
- **Qué nunca muestra:** IMEI, número de serie, diagnóstico interno, notas, técnico ni el apellido del cliente.
- Un token inválido, vencido o revocado recibe la misma respuesta: no permite distinguir cuál de los tres casos es.
- La página se sirve con `Referrer-Policy: no-referrer`, `noindex` y `Cache-Control: private, no-store`.
- **Límite de pedidos:**
  - La protección principal es la entropía del token: probar tokens al azar es inviable.
  - Para limitar abusos se recomienda una regla de rate limit del Firewall de Vercel sobre `/portal/*`, por ejemplo 60 pedidos por minuto por IP.
  - La app no lo implementa en memoria porque en serverless no sería confiable.

## Notificaciones internas

La campana del encabezado avisa a cada usuario:

- **orden asignada:** al técnico al que se la asignaron;
- **stock bajo:** a quienes gestionan inventario, cuando un producto cruza el mínimo;
- **WhatsApp no enviado o no entregado:** a quienes gestionan automatizaciones;
- **cuenta de WhatsApp con error:** a los administradores.

Cada usuario ve solo sus notificaciones (RLS).
