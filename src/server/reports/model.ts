/** Modelo genérico de informe: los cargadores producen bloques y un único renderizador los dibuja. */
export type Tone = "default" | "danger" | "warning" | "success" | "muted";

export type Block =
  | { type: "kv"; items: [string, string][]; columns?: 2 | 3 | 4 }
  | { type: "text"; text: string; tone?: Tone }
  | { type: "list"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][]; widths?: number[]; empty?: string }
  | { type: "notice"; title: string; text: string; tone: Tone }
  | { type: "chips"; items: string[] };

export interface ReportSection {
  title: string;
  blocks: Block[];
}

export interface ReportModel {
  /** Clave del tipo (animal, inspection, …) */
  type: string;
  title: string;
  subtitle?: string;
  entityId?: string | null;
  sections: ReportSection[];
  /** Espacio para observaciones manuscritas y firma (por defecto sí). */
  signature?: boolean;
  disclaimer?: string;
}

export interface ReportMeta {
  orgName: string;
  orgRegion: string | null;
  isDemo: boolean;
  generatedAt: string;
  generatedBy: string;
  professionalId: string | null;
  code: string;
}
