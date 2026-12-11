import { z } from "zod";

/**
 * Esquemas Zod compartidos: los usan las acciones del servidor (autoritativas),
 * la sincronización sin conexión y los formularios del cliente.
 */

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const requiredText = (min: number, max: number, msg = "Campo obligatorio.") => z.string().trim().min(min, msg).max(max, `Máximo ${max} caracteres.`);

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
const optionalDate = z
  .union([isoDate, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
export const uuid = z.uuid("Identificador inválido.");
export const optionalUuid = z
  .union([uuid, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

/** Checkbox de formulario ("on") o booleano JSON. */
export const checkbox = z
  .union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false"), z.literal(""), z.null()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

const optionalNumber = (min: number, max: number, msg = "Valor fuera de rango.") =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(",", "."))))
    .refine((v) => v === null || (Number.isFinite(v) && v >= min && v <= max), msg);

/** Lista separada por comas o saltos de línea (signos, etiquetas). */
export const tagList = (maxItems: number, maxLen = 80) =>
  z
    .union([z.string(), z.array(z.string()), z.null()])
    .optional()
    .transform((v) => {
      const arr = Array.isArray(v) ? v : (v ?? "").split(/[,\n]/);
      return [...new Set(arr.map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, maxItems).map((s) => s.slice(0, maxLen));
    });

const notFuture = (d: string | null) => !d || d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

// --- Auth -------------------------------------------------------------------
export const emailSchema = z.email("Correo electrónico inválido.").trim().toLowerCase();
export const passwordSchema = z
  .string()
  .min(8, "Mínimo 8 caracteres.")
  .max(72, "Máximo 72 caracteres.")
  .regex(/[A-Za-z]/, "Debe incluir letras.")
  .regex(/\d/, "Debe incluir al menos un número.");

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresá tu nombre.").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Ingresá tu contraseña."),
});

// --- Organización y equipo ----------------------------------------------------
export const organizationSchema = z.object({
  name: requiredText(2, 80, "Ingresá un nombre (mínimo 2 caracteres)."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$/, "Solo minúsculas, números y guiones (3 a 48 caracteres)."),
  kind: optionalText(60),
  region: optionalText(120),
});

export const organizationUpdateSchema = organizationSchema.omit({ slug: true }).extend({
  timezone: z.string().trim().min(3).max(60),
});

export const memberRoles = ["admin", "supervisor", "inspector", "viewer"] as const;
export const inviteSchema = z.object({ email: emailSchema, role: z.enum(memberRoles, "Rol inválido.") });
export const roleChangeSchema = z.object({ userId: uuid, role: z.enum(memberRoles) });

export const profileSchema = z.object({
  full_name: requiredText(2, 120, "Ingresá tu nombre."),
  professional_id: optionalText(60),
});

// --- Especies y establecimientos ---------------------------------------------
export const speciesSchema = z.object({
  name: requiredText(2, 60, "Ingresá el nombre de la especie."),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{2,30}$/, "Código: minúsculas, números o guion bajo (2 a 30)."),
});

export const establishmentKinds = ["campo", "tambo", "haras", "feedlot", "granja", "refugio", "clinica", "domicilio", "via_publica", "otro"] as const;
export const establishmentSchema = z
  .object({
    name: requiredText(2, 120, "Ingresá el nombre del establecimiento."),
    kind: z.enum(establishmentKinds),
    address: optionalText(200),
    locality: optionalText(120),
    zone: optionalText(80),
    latitude: optionalNumber(-90, 90, "Latitud inválida (−90 a 90)."),
    longitude: optionalNumber(-180, 180, "Longitud inválida (−180 a 180)."),
    responsible_name: optionalText(120),
    phone: optionalText(40),
    registry_number: optionalText(60),
    notes: optionalText(2000),
    active: checkbox,
  })
  .refine((v) => (v.latitude === null) === (v.longitude === null), { message: "Completá latitud y longitud, o ninguna.", path: ["longitude"] });

// --- Animales -------------------------------------------------------------------
export const animalSexes = ["male", "female", "unknown"] as const;
export const healthStatuses = ["healthy", "observation", "sick", "treatment", "isolation", "deceased", "transferred"] as const;

export const animalSchema = z.object({
  code: optionalText(40),
  name: optionalText(120),
  species_id: uuid,
  breed: optionalText(80),
  sex: z.enum(animalSexes).default("unknown"),
  birth_date: optionalDate.refine(notFuture, "La fecha no puede ser futura."),
  birth_date_estimated: checkbox,
  color: optionalText(80),
  markings: optionalText(500),
  tag_number: optionalText(60),
  microchip: optionalText(23).refine((v) => !v || /^[0-9A-Za-z]{6,23}$/.test(v), "Microchip: 6 a 23 letras o números, sin espacios."),
  establishment_id: optionalUuid,
  location_detail: optionalText(120),
  health_status: z.enum(healthStatuses).default("healthy"),
  responsible_id: optionalUuid,
  owner_name: optionalText(120),
  owner_contact: optionalText(120),
  notes: optionalText(4000),
});
export type AnimalInput = z.infer<typeof animalSchema>;

export const archiveSchema = z.object({
  reason: requiredText(3, 300, "Indicá el motivo de la baja."),
  status: z.enum(["deceased", "transferred"]),
});

export const voidSchema = z.object({ reason: requiredText(3, 300, "Indicá el motivo de la anulación.") });

// --- Actuaciones sanitarias ---------------------------------------------------
export const healthEventKinds = ["vaccination", "deworming", "treatment", "vet_control", "exam", "procedure", "other"] as const;
export const healthEventSchema = z
  .object({
    animal_id: uuid,
    kind: z.enum(healthEventKinds),
    event_date: isoDate.refine(notFuture, "La fecha no puede ser futura."),
    product: optionalText(160),
    dose: optionalText(120),
    route: optionalText(60),
    batch: optionalText(60),
    prescribed_by: optionalText(160),
    administered_by: optionalText(160),
    next_due_date: optionalDate,
    notes: optionalText(4000),
    incident_id: optionalUuid,
    client_uuid: optionalUuid,
  })
  .refine((v) => v.kind !== "treatment" || Boolean(v.prescribed_by), {
    message: "Registrá qué profesional veterinario indicó el tratamiento.",
    path: ["prescribed_by"],
  })
  .refine((v) => !v.next_due_date || v.next_due_date >= v.event_date, { message: "Debe ser posterior a la fecha de la actuación.", path: ["next_due_date"] });

// --- Inspecciones ----------------------------------------------------------------
export const behaviors = ["normal", "apathetic", "restless", "aggressive", "isolated", "other"] as const;
export const feedings = ["normal", "reduced", "absent", "increased", "unknown"] as const;
export const generalStates = ["good", "fair", "poor", "critical"] as const;
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.enum(values), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? (v as T[number]) : null));

export const inspectionSchema = z
  .object({
    kind: z.enum(["individual", "group", "biosecurity"]).default("individual"),
    performed_at: z.iso.datetime({ offset: true, error: "Fecha y hora inválidas." }).optional(),
    establishment_id: optionalUuid,
    animal_id: optionalUuid,
    group_label: optionalText(120),
    group_size: optionalNumber(1, 100000, "Cantidad inválida."),
    species_id: optionalUuid,
    body_condition: optionalNumber(1, 5, "Escala de 1 a 5."),
    temperature_c: optionalNumber(30, 45, "Temperatura entre 30 y 45 °C."),
    behavior: optionalEnum(behaviors),
    feeding: optionalEnum(feedings),
    general_state: optionalEnum(generalStates),
    lesions: optionalText(2000),
    clinical_signs: tagList(40),
    observations: optionalText(4000),
    actions_taken: optionalText(2000),
    follow_up_required: checkbox,
    follow_up_date: optionalDate,
    checklist: z.record(z.string().max(60), z.union([z.enum(["ok", "fail", "na"]), z.string().max(300)])).default({}),
    latitude: optionalNumber(-90, 90),
    longitude: optionalNumber(-180, 180),
    session_id: optionalUuid,
    client_uuid: optionalUuid,
  })
  .refine((v) => v.kind === "biosecurity" || v.animal_id || v.group_label, {
    message: "Elegí un animal o describí el grupo inspeccionado.",
    path: ["animal_id"],
  });
export type InspectionInput = z.infer<typeof inspectionSchema>;

// --- Incidentes ------------------------------------------------------------------
export const severities = ["low", "moderate", "high", "critical"] as const;
export const incidentStatuses = ["open", "monitoring", "resolved", "closed", "dismissed"] as const;
export const incidentSchema = z.object({
  title: requiredText(3, 160, "Describí brevemente el caso (mínimo 3 caracteres)."),
  description: optionalText(6000),
  animal_id: optionalUuid,
  establishment_id: optionalUuid,
  species_id: optionalUuid,
  affected_count: optionalNumber(1, 100000, "Cantidad inválida.").transform((v) => v ?? 1),
  signs: tagList(40),
  severity: z.enum(severities).default("moderate"),
  suspected_outbreak: checkbox,
  zoonotic_suspicion: checkbox,
  vet_notified: checkbox,
  vet_name: optionalText(160),
  occurred_at: z.iso.datetime({ offset: true }).optional(),
  inspection_id: optionalUuid,
  ai_analysis_id: optionalUuid,
  source: z.enum(["manual", "inspection", "intelligence", "field"]).default("manual"),
  client_uuid: optionalUuid,
});

export const incidentStatusSchema = z.object({
  status: z.enum(incidentStatuses),
  note: optionalText(4000),
  resolution: optionalText(4000),
});

export const incidentUpdateSchema = z.object({ body: requiredText(1, 4000, "Escribí la actualización.") });

// --- Observaciones -----------------------------------------------------------------
export const noteSchema = z.object({
  animal_id: uuid,
  body: requiredText(1, 4000, "Escribí la observación."),
  is_concern: checkbox,
  client_uuid: optionalUuid,
});

// --- Tareas y protocolos -----------------------------------------------------------
export const taskKinds = ["vaccination", "deworming", "inspection", "vet_control", "treatment_followup", "follow_up", "reminder", "other"] as const;
export const taskPriorities = ["low", "normal", "high", "urgent"] as const;
export const taskSchema = z.object({
  kind: z.enum(taskKinds),
  title: requiredText(3, 160, "Ingresá un título (mínimo 3 caracteres)."),
  description: optionalText(2000),
  due_date: isoDate,
  animal_id: optionalUuid,
  establishment_id: optionalUuid,
  incident_id: optionalUuid,
  assigned_to: optionalUuid,
  priority: z.enum(taskPriorities).default("normal"),
});

export const taskCompletionSchema = z.object({ notes: optionalText(2000) });

export const protocolKinds = ["vaccination", "deworming", "vet_control", "inspection"] as const;
export const protocolSchema = z
  .object({
    name: requiredText(3, 120, "Ingresá un nombre."),
    species_id: uuid,
    kind: z.enum(protocolKinds),
    description: optionalText(4000),
    product_hint: optionalText(160),
    min_age_days: optionalNumber(0, 36500).transform((v) => v ?? 0),
    max_age_days: optionalNumber(0, 36500),
    interval_days: z.coerce.number({ error: "Indicá cada cuántos días se repite." }).int().min(1).max(3650),
    context: optionalText(300),
  })
  .refine((v) => v.max_age_days === null || v.max_age_days >= v.min_age_days, { message: "Debe ser mayor o igual a la edad mínima.", path: ["max_age_days"] });

export const professionalValidationSchema = z.object({
  name: requiredText(3, 160, "Nombre y apellido del profesional veterinario."),
  license: requiredText(2, 60, "Matrícula profesional."),
  confirm: checkbox.refine((v) => v, "Confirmá que el profesional revisó el contenido."),
});

// --- Alertas ---------------------------------------------------------------------------
export const alertUpdateSchema = z.object({
  status: z.enum(["open", "acknowledged", "resolved", "dismissed"]),
  assigned_to: optionalUuid,
  due_date: optionalDate,
  notes: optionalText(2000),
});

export const manualAlertSchema = z.object({
  title: requiredText(3, 200, "Ingresá un título."),
  detail: optionalText(2000),
  severity: z.enum(["critical", "high", "moderate", "info"]),
  animal_id: optionalUuid,
  establishment_id: optionalUuid,
  assigned_to: optionalUuid,
  due_date: optionalDate,
});

export const ruleParamsSchema = z.record(z.string().regex(/^[a-z_]{2,30}$/), z.coerce.number().int().min(0).max(3650));

// --- VETGUARD Intelligence -------------------------------------------------------------
export const aiImageSchema = z.object({
  media_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  data: z
    .string()
    .max(2_800_000, "Imagen demasiado grande (máx. ~2 MB).")
    .regex(/^[A-Za-z0-9+/=]+$/, "Imagen inválida."),
});

export const analyzeRequestSchema = z.object({
  text: requiredText(10, 6000, "Describí lo observado (mínimo 10 caracteres)."),
  animal_id: optionalUuid,
  images: z.array(aiImageSchema).max(3, "Máximo 3 imágenes.").default([]),
});

export const tagScanRequestSchema = z.object({ image: aiImageSchema });
