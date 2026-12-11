/**
 * Tipos de dominio que reflejan el esquema de Postgres (supabase/migrations).
 */
export type AnimalSex = "male" | "female" | "unknown";
export type HealthStatus = "healthy" | "observation" | "sick" | "treatment" | "isolation" | "deceased" | "transferred";
export type HealthEventKind = "vaccination" | "deworming" | "treatment" | "vet_control" | "exam" | "procedure" | "other";
export type Severity = "low" | "moderate" | "high" | "critical";
export type IncidentStatus = "open" | "monitoring" | "resolved" | "closed" | "dismissed";
export type AlertSeverity = "critical" | "high" | "moderate" | "info";
export type AlertStatus = "open" | "acknowledged" | "resolved" | "dismissed";
export type TaskKind = "vaccination" | "deworming" | "inspection" | "vet_control" | "treatment_followup" | "follow_up" | "reminder" | "other";
export type TaskStatus = "pending" | "done" | "cancelled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type InspectionKind = "individual" | "group" | "biosecurity";
export type Urgency = "emergency" | "urgent" | "priority" | "routine";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  professional_id: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  kind: string | null;
  region: string | null;
  timezone: string;
  is_demo: boolean;
  created_at: string;
}

export interface Species {
  id: string;
  code: string;
  name: string;
  icon: string;
  is_system: boolean;
  active: boolean;
}

export interface Establishment {
  id: string;
  name: string;
  kind: string;
  address: string | null;
  locality: string | null;
  zone: string | null;
  latitude: number | null;
  longitude: number | null;
  responsible_name: string | null;
  phone: string | null;
  registry_number: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
}

export interface Animal {
  id: string;
  code: string;
  name: string | null;
  species_id: string;
  breed: string | null;
  sex: AnimalSex;
  birth_date: string | null;
  birth_date_estimated: boolean;
  color: string | null;
  markings: string | null;
  tag_number: string | null;
  microchip: string | null;
  establishment_id: string | null;
  location_detail: string | null;
  health_status: HealthStatus;
  responsible_id: string | null;
  owner_name: string | null;
  owner_contact: string | null;
  notes: string | null;
  photo_path: string | null;
  qr_token: string;
  archived_at: string | null;
  archived_reason: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface HealthEvent {
  id: string;
  animal_id: string;
  kind: HealthEventKind;
  event_date: string;
  product: string | null;
  dose: string | null;
  route: string | null;
  batch: string | null;
  prescribed_by: string | null;
  administered_by: string | null;
  next_due_date: string | null;
  notes: string | null;
  incident_id: string | null;
  created_by: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

export interface Inspection {
  id: string;
  kind: InspectionKind;
  performed_at: string;
  inspector_id: string | null;
  establishment_id: string | null;
  animal_id: string | null;
  group_label: string | null;
  group_size: number | null;
  species_id: string | null;
  body_condition: number | null;
  temperature_c: number | null;
  behavior: string | null;
  feeding: string | null;
  general_state: string | null;
  lesions: string | null;
  clinical_signs: string[];
  observations: string | null;
  actions_taken: string | null;
  follow_up_required: boolean;
  follow_up_date: string | null;
  checklist: Record<string, unknown>;
  latitude: number | null;
  longitude: number | null;
  session_id: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

export interface Incident {
  id: string;
  code: string;
  title: string;
  description: string | null;
  animal_id: string | null;
  establishment_id: string | null;
  species_id: string | null;
  affected_count: number;
  signs: string[];
  severity: Severity;
  status: IncidentStatus;
  suspected_outbreak: boolean;
  zoonotic_suspicion: boolean;
  vet_notified: boolean;
  vet_name: string | null;
  occurred_at: string;
  resolved_at: string | null;
  resolution: string | null;
  assigned_to: string | null;
  source: string;
  inspection_id: string | null;
  ai_analysis_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface IncidentUpdate {
  id: string;
  incident_id: string;
  body: string;
  status_from: string | null;
  status_to: string | null;
  author_id: string | null;
  created_at: string;
}

export interface AnimalNote {
  id: string;
  animal_id: string;
  body: string;
  is_concern: boolean;
  author_id: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

export interface Attachment {
  id: string;
  animal_id: string | null;
  entity_type: "animal" | "inspection" | "incident" | "health_event";
  entity_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  kind: "photo" | "document";
  caption: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface Task {
  id: string;
  kind: TaskKind;
  title: string;
  description: string | null;
  due_date: string;
  animal_id: string | null;
  establishment_id: string | null;
  incident_id: string | null;
  assigned_to: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  completed_at: string | null;
  completed_by: string | null;
  completion_notes: string | null;
  source: string;
  protocol_id: string | null;
  origin_id: string | null;
  created_at: string;
}

export interface Protocol {
  id: string;
  name: string;
  species_id: string;
  kind: "vaccination" | "deworming" | "vet_control" | "inspection";
  description: string | null;
  product_hint: string | null;
  min_age_days: number;
  max_age_days: number | null;
  interval_days: number;
  context: string | null;
  status: "draft" | "validated" | "archived";
  validated_by_name: string | null;
  validated_license: string | null;
  validated_at: string | null;
  created_at: string;
}

export interface AlertRule {
  id: string;
  key: string;
  name: string;
  description: string;
  category: "operational" | "clinical";
  severity: AlertSeverity;
  enabled: boolean;
  params: Record<string, number>;
  reviewed_by_name: string | null;
  reviewed_license: string | null;
  reviewed_at: string | null;
}

export interface Alert {
  id: string;
  rule_key: string;
  dedupe_key: string;
  severity: AlertSeverity;
  title: string;
  detail: string | null;
  animal_id: string | null;
  establishment_id: string | null;
  incident_id: string | null;
  task_id: string | null;
  status: AlertStatus;
  assigned_to: string | null;
  due_date: string | null;
  notes: string | null;
  auto_resolved: boolean;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  created_at: string;
}

export interface Member {
  user_id: string;
  role: import("@/lib/auth/permissions").Role;
  full_name: string | null;
  email: string | null;
}
