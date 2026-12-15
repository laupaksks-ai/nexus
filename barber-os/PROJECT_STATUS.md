# BARBER OS — Estado del proyecto

Última actualización: 15/12/2026 · **Fase actual: 1 completada (pendiente validación E2E contra Supabase real)**

## Funcionalidades terminadas (Fase 1)

| Área | Detalle | Verificado con |
| --- | --- | --- |
| Arquitectura | Monolito modular, app independiente en `barber-os/`, documentación en `docs/ARCHITECTURE.md` | Revisión |
| Base de datos | 7 migraciones versionadas: tenants, perfiles, roles, permisos, membresías, invitaciones, super admins, planes, suscripciones, servicios, equipo, horarios, descansos, clientes, turnos, historial de turnos, cobros, auditoría, notificaciones | Tests DB |
| Multi-tenancy | RLS en todas las tablas, FKs compuestas `(tenant_id, id)`, `tenant_id` inmutable, anon sin acceso salvo catálogo de planes | 49 tests DB |
| Roles | Owner, Manager, Receptionist, Barber (matriz en `role_permissions`, idéntica a la de TypeScript) + Super Admin de plataforma sin acceso a clientes/turnos/cobros | Tests DB + unit |
| Doble reserva | Restricción `EXCLUDE` gist por barbero y rango; probado con dos conexiones concurrentes | Test DB |
| Trazabilidad | Cobros inmutables (solo inserción), auditoría inmutable por triggers, historial de cada turno | Tests DB |
| Suscripción | Alta con prueba de 14 días del plan por defecto; planes/precios como datos (START 14.900 / PRO 29.900 / AI 49.900 ARS iniciales); solo la plataforma modifica suscripciones | Tests DB |
| Autenticación | Registro (con aceptación de términos), ingreso, recuperación, cambio de contraseña, callback PKCE/OTP, protección de rutas en `proxy.ts` | Build + unit |
| Onboarding | Creación de barbería (slug, teléfono E.164, zona horaria, dueño-barbero opcional) y demo ficticia separada | Tests DB + build |
| Equipo | Invitaciones por enlace (token hasheado, vence en 7 días, ligado al correo), cambio de rol con jerarquía, quitar miembro, último dueño protegido | Tests DB |
| Dashboard | Facturación del día/mes/período, turnos, completados, cancelaciones, ausencias, ocupación (horario − descansos), clientes nuevos, barberos activos, ticket promedio, comparación con período anterior, gráfico diario, próximos clientes, filtros por fecha. Barbero: solo lo propio y sin importes | Tests DB + QA visual |
| Configuración | Datos de la barbería, equipo, suscripción (lectura), auditoría paginada, perfil | Build |
| Diseño | Tema negro/grafito/blanco/plata, responsive, navegación inferior móvil, estados vacíos, carga y error | QA visual 1440 px y Pixel 5 |
| Legal | Borradores de privacidad (Ley 25.326) y términos, marcados para revisión legal | — |

## Pruebas realizadas

- `npm test` — 43 tests unitarios (permisos, teléfonos AR, slugs, formularios, fechas por zona horaria, avisos de suscripción, redirecciones, mapeo de errores): **OK**
- `npm run test:db` — 49 tests sobre PostgreSQL 16 real: **OK**
- `npm run typecheck`, `npm run lint`, `next build`: **OK**
- QA visual con Playwright: portada, registro y panel (con métricas reales calculadas por `dashboard_summary` sobre la demo) en escritorio y celular. Se corrigieron: logo SVG en móvil, desborde del filtro de fechas, porcentajes partidos, mayúsculas de la etiqueta de período.

## Errores conocidos / limitaciones

- **Sin prueba E2E contra un proyecto Supabase real**: Auth/PostgREST no se pudieron ejercitar en este entorno. Hay que aplicar las migraciones a un proyecto y recorrer registro → barbería → invitación → panel.
- Las invitaciones se comparten copiando el enlace: el envío por correo requiere configurar el proveedor de e-mail.
- El estado `suspended` todavía no bloquea la escritura (se aplicará en la fase 4 junto con Mercado Pago).
- Rate limiting no implementado aún (necesario antes de abrir las reservas públicas en la fase 2).
- El onboarding no permite subir logo (Storage se incorpora en la fase 2 con fotos de barberos).

## Pendientes / próximos pasos (Fase 2)

1. Validar Fase 1 en Supabase real (checklist arriba).
2. Servicios: ABM con duración, buffer y precio.
3. Equipo: fichas de barberos, servicios habilitados, comisión, foto (Storage).
4. Horarios, descansos, feriados y bloqueos (`time_off`).
5. Motor de disponibilidad en SQL (zona horaria, buffers, descansos, bloqueos).
6. Reserva pública `/b/[slug]` sin cuenta: RPC acotada, rate limiting, prevención de abuso, confirmación, cancelación/reprogramación por enlace firmado, lista de espera, señas (estructura).
7. Agenda operativa (día/semana por barbero) con acciones de un toque: confirmar, completar, ausente, cobrar.
8. CRM: ficha, historial, métricas calculadas, filtros (frecuentes, nuevos, inactivos, VIP, cancelaciones) y exportación autorizada.
9. E2E con Playwright del flujo de reserva.
