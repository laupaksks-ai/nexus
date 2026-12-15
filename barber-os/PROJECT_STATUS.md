# BARBER OS — Estado del proyecto

Última actualización: 15/12/2026 · **Fase actual: 2 completada** (Reservas, Agenda, Servicios, Equipo, Clientes)

## Validación sobre Supabase

No hubo acceso a un proyecto Supabase en la nube: la API de gestión rechazó la credencial disponible y no se cargó otra. En su lugar, todo se validó contra el **stack oficial de Supabase en local** (`supabase start`, Docker):

- Las 9 migraciones se aplican sin errores sobre la imagen oficial de Postgres 17 de Supabase.
- La app (build de producción) se recorrió de punta a punta con Auth, PostgREST y RLS reales (`npm run test:e2e`).

Falta repetir `supabase db push` y la prueba E2E sobre el proyecto de producción cuando exista (ver checklist abajo).

## Funcionalidades terminadas

### Fase 2

| Área | Detalle | Verificado con |
| --- | --- | --- |
| Servicios | Alta y edición con duración, margen posterior (buffer), precio, seña sugerida, pausa/activación, aviso “sin barberos” | E2E + unit |
| Equipo | Fichas de barberos (nombre visible, cuenta vinculada, teléfono, correo, color, comisión, presentación, activo), servicios habilitados, horario semanal con varios tramos y descansos (guardado atómico), vacaciones y ausencias | E2E + tests DB |
| Bloqueos | Feriados y cierres de toda la barbería; vacaciones o ausencias por barbero; quitan esos horarios de la disponibilidad | Tests DB |
| Motor de disponibilidad | En SQL, por zona horaria de la barbería: horario − descansos − bloqueos − turnos activos (con buffer), intervalo configurable, anticipación mínima, ventana máxima, “cualquier barbero” | 25 tests DB + E2E |
| Reserva pública `/b/<slug>` | Sin cuenta, para celular: servicio → barbero o cualquiera → día y horario → datos con aceptación de privacidad y consentimiento de marketing opcional → confirmación con enlace de gestión | E2E (Pixel 5) |
| Anti-abuso | Validación en la base de datos. Máximo de turnos activos por teléfono (configurable). No se permiten turnos duplicados. Límite de 30 reservas online cada 10 minutos por barbería. Lista de espera: hasta 3 pedidos por teléfono por día. Una barbería suspendida no recibe reservas. Si dos clientes reservan el mismo horario a la vez, solo una reserva entra | Tests DB (incl. 2 conexiones concurrentes) + E2E |
| Gestión por enlace | Token aleatorio (solo se guarda su hash). Permite ver, reprogramar con el mismo barbero y cancelar, respetando la anticipación configurada. No expone el teléfono del cliente | Tests DB + E2E |
| Lista de espera | Si no hay horarios, el cliente se anota; recepción la ve en la agenda del día y la marca contactada/agendada/descartada | Tests DB |
| Agenda | Vista diaria por barbero (columnas en escritorio, apilada en celular). Navegación por día y filtro por barbero. Alta de turno con búsqueda de cliente o alta rápida y horarios sugeridos. Acciones: confirmar, completar, ausente, deshacer ausencia, reprogramar (con historial), cancelar con motivo. Cobro rápido con propina, que registra el pago (no lo procesa) y completa el turno. El barbero solo opera su propia agenda | E2E + tests DB |
| Clientes (CRM) | Listado con búsqueda y segmentos: frecuentes, nuevos, inactivos, VIP (umbral configurable), cancelan seguido, archivados. Ficha con visitas, próximo turno, cancelaciones y ausencias, gasto total (solo con permiso de finanzas), barbero habitual e historial. Edición, preferencias, notas y archivado. Consentimiento de marketing con fecha y origen | E2E + tests DB |
| Exportación | CSV solo para dueño/encargado, con protección contra inyección de fórmulas; cada exportación queda en auditoría | E2E + unit |
| Ajustes de reservas | Intervalo, anticipación mínima, ventana, anticipación para cancelar, máximo por teléfono, confirmación automática, umbral VIP; enlace público para copiar | E2E |

### Fase 1

| Área | Detalle | Verificado con |
| --- | --- | --- |
| Arquitectura | Monolito modular, app independiente en `barber-os/`, documentación en `docs/ARCHITECTURE.md` | Revisión |
| Multi-tenancy | RLS en todas las tablas, FKs compuestas `(tenant_id, id)`, `tenant_id` inmutable, anon solo vía funciones públicas acotadas | Tests DB |
| Roles | Owner, Manager, Receptionist, Barber + Super Admin de plataforma sin acceso a datos de clientes | Tests DB + unit |
| Doble reserva | Restricción `EXCLUDE` por barbero y rango horario | Tests DB + E2E |
| Trazabilidad | Cobros inmutables, auditoría inmutable, historial de cada turno | Tests DB |
| Suscripción | Prueba de 14 días; planes y precios como datos | Tests DB |
| Auth, onboarding, equipo (accesos), dashboard, configuración, legal | Ver detalle en `docs/ARCHITECTURE.md` | Tests DB + E2E (registro y onboarding) |

## Pruebas realizadas

- `npm test`: 52 tests unitarios, **OK**. Cubren permisos, teléfonos, fechas y zonas horarias (incluido el horario de verano de Chile), validaciones de reservas, CSV seguro y ajustes.
- `npm run test:db`: 77 tests, **OK**, sobre PostgreSQL 16 y sobre el Postgres 17 de Supabase.
- `npm run test:e2e`, **OK, sin errores de consola**. Recorre:
  1. registro y creación de la barbería;
  2. servicios, dos barberos con horarios, y ajustes de reservas;
  3. reserva pública desde un celular;
  4. el mismo horario: el segundo cliente queda con el otro barbero y al tercero ya no se le ofrece;
  5. reprogramación por enlace;
  6. agenda, cobro con propina y alta de un turno interno;
  7. clientes y exportación CSV;
  8. un turno cobrado no se puede cancelar online; la cancelación por enlace funciona.
- `npm run typecheck`, `npm run lint`, `next build`: **OK**.
- QA visual a 1440 px y en Pixel 5. Se corrigieron:
  - la agenda en celular, que ahora se apila;
  - la etiqueta de la barra inferior;
  - el formato del teléfono en la página pública;
  - la autoselección del barbero en “Nuevo turno”.

## Decisiones a revisar

- Desde la agenda interna el personal puede agendar fuera del horario publicado (por ejemplo, un turno especial). La superposición sigue bloqueada por la base de datos; las reservas online solo usan horarios libres.
- Si un barbero da de alta un walk-in con un teléfono ya registrado, el turno se asocia a esa ficha existente aunque el barbero no pudiera verla antes.
- Mercado Pago se puede elegir como medio de pago, pero solo como registro manual. El cobro real llega en la fase 4.

## Errores conocidos / limitaciones

- **No validado sobre un proyecto Supabase en la nube** (ver arriba). Checklist de puesta en marcha:
  1. `supabase db push`
  2. URL de callback en Auth
  3. `npm run test:e2e` apuntando al deploy
- Fotos de barberos y logo: requieren Storage (pendiente; la ficha lo indica).
- Recordatorios y confirmaciones automáticas por WhatsApp o correo: fase 5 / proveedor de e-mail. Hoy la confirmación se muestra en pantalla con el enlace de gestión.
- Señas: el monto se informa al reservar, pero el cobro online requiere Mercado Pago (fase 4).
- No hay vista semanal de agenda (solo diaria).
- El límite de reservas es por barbería y por teléfono, no por IP. Para un límite por IP hace falta un servicio externo (por ejemplo, el firewall de Vercel) al desplegar.
- El estado `suspended` bloquea las reservas online, pero todavía no bloquea la escritura interna (fase 4).

## Próximos pasos (Fase 3: Finanzas, caja, comisiones, inventario, reportes)

1. Caja diaria, ingresos y gastos, liquidación de comisiones por barbero y reversos de cobros.
2. Inventario: productos, stock y ventas en mostrador.
3. Reportes: ingresos por barbero, servicio y medio de pago; exportaciones.
