"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createCustomerAction, findDuplicatesAction, updateCustomerAction, type DuplicateCandidate } from "./actions";
import { CustomerPicker } from "./customer-picker";
import { CONTACT_LABELS, CONTACT_PREFERENCES, SEGMENT_LABELS, SEGMENTS } from "./schema";

export interface CustomerFormValues {
  id?: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  document_id: string | null;
  notes: string | null;
  tags: string[];
  segment: string;
  contact_preference: string;
  marketing_consent: boolean;
  marketing_consent_at?: string | null;
  referred_by: { id: string; full_name: string } | null;
}

const REASON_LABELS: Record<DuplicateCandidate["reason"], string> = { phone: "mismo teléfono", email: "mismo correo", name: "nombre parecido" };

export function CustomerForm({ initial, onCreated }: { initial?: CustomerFormValues; onCreated?: (customer: { id: string; full_name: string; phone: string | null }) => void }) {
  const router = useRouter();
  const editing = Boolean(initial?.id);
  const formRef = useRef<HTMLFormElement>(null);
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [referred, setReferred] = useState(initial?.referred_by ?? null);
  const action = editing ? updateCustomerAction.bind(null, initial!.id!) : createCustomerAction;
  const { run, pending, fieldErrors } = useServerAction(action);

  // Busca duplicados al terminar de escribir nombre, teléfono o correo.
  const [probe, setProbe] = useState({ full_name: initial?.full_name ?? "", phone: initial?.phone ?? "", email: initial?.email ?? "" });
  useEffect(() => {
    const handle = setTimeout(async () => {
      if (probe.full_name.trim().length < 3 && probe.phone.replace(/\D/g, "").length < 6 && !probe.email.includes("@")) {
        setDuplicates([]);
        return;
      }
      const r = await findDuplicatesAction({ ...probe, excludeId: initial?.id ?? null });
      if (r.ok) setDuplicates(r.data);
    }, 450);
    return () => clearTimeout(handle);
  }, [probe, initial?.id]);

  const onField = () => {
    const f = formRef.current;
    if (!f) return;
    const fd = new FormData(f);
    setProbe({ full_name: String(fd.get("full_name") ?? ""), phone: String(fd.get("phone") ?? ""), email: String(fd.get("email") ?? "") });
  };

  return (
    <form
      ref={formRef}
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      action={async (fd) => {
        const r = await run(fd);
        if (!r.ok) return;
        if (editing) {
          router.push(`/customers/${initial!.id}`);
        } else {
          const id = (r.data as { id: string }).id;
          if (onCreated) onCreated({ id, full_name: String(fd.get("full_name")), phone: (fd.get("phone") as string) || null });
          else router.push(`/customers/${id}`);
        }
        router.refresh();
      }}
    >
      <FormField label="Nombre y apellido" htmlFor="full_name" error={fieldErrors.full_name}>
        <Input id="full_name" name="full_name" defaultValue={initial?.full_name} required maxLength={120} autoComplete="off" onBlur={onField} onChange={onField} />
      </FormField>
      <FormField label="Teléfono / WhatsApp" htmlFor="phone" error={fieldErrors.phone} hint="Cualquier formato: 351 15 555-1234, +54 9 351…">
        <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={initial?.phone ?? ""} maxLength={40} onBlur={onField} onChange={onField} />
      </FormField>

      {duplicates.length > 0 ? (
        <div role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm sm:col-span-2">
          <p className="flex items-center gap-2 font-medium text-warning">
            <AlertTriangle className="size-4" /> Posible cliente repetido
          </p>
          <ul className="mt-2 space-y-1">
            {duplicates.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-2">
                <Link href={`/customers/${d.id}`} className="font-medium underline-offset-4 hover:underline" target={onCreated ? "_blank" : undefined}>
                  {d.full_name}
                </Link>
                <span className="text-muted-foreground">
                  {d.phone ?? d.email ?? ""} · {REASON_LABELS[d.reason]}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Revisalo antes de guardar. Si es otra persona, podés continuar igual.</p>
        </div>
      ) : null}

      <FormField label="Correo (opcional)" htmlFor="email" error={fieldErrors.email}>
        <Input id="email" name="email" type="email" defaultValue={initial?.email ?? ""} maxLength={120} onBlur={onField} onChange={onField} />
      </FormField>
      <FormField label="DNI / CUIT (opcional)" htmlFor="document_id" error={fieldErrors.document_id}>
        <Input id="document_id" name="document_id" defaultValue={initial?.document_id ?? ""} maxLength={20} inputMode="numeric" />
      </FormField>
      <FormField label="Segmento" htmlFor="segment" error={fieldErrors.segment}>
        <NativeSelect id="segment" name="segment" defaultValue={initial?.segment ?? "regular"}>
          {SEGMENTS.map((s) => (
            <option key={s} value={s}>
              {SEGMENT_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Contacto preferido" htmlFor="contact_preference" error={fieldErrors.contact_preference}>
        <NativeSelect id="contact_preference" name="contact_preference" defaultValue={initial?.contact_preference ?? "whatsapp"}>
          {CONTACT_PREFERENCES.map((c) => (
            <option key={c} value={c}>
              {CONTACT_LABELS[c]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Etiquetas (separadas por coma)" htmlFor="tags" error={fieldErrors.tags} hint="Ej.: gremio, mayorista, instagram">
        <Input id="tags" name="tags" defaultValue={initial?.tags.join(", ") ?? ""} maxLength={300} />
      </FormField>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Referido por (opcional)</span>
        <CustomerPicker name="referred_by" value={referred} onChange={setReferred} excludeId={initial?.id} placeholder="Buscar cliente que lo recomendó…" />
        {fieldErrors.referred_by ? <p className="text-xs text-destructive">{fieldErrors.referred_by[0]}</p> : null}
      </div>
      <FormField label="Notas internas" htmlFor="notes" error={fieldErrors.notes} className="sm:col-span-2">
        <Textarea id="notes" name="notes" defaultValue={initial?.notes ?? ""} rows={3} maxLength={2000} />
      </FormField>
      <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
        <input type="checkbox" name="marketing_consent" defaultChecked={initial?.marketing_consent} className="mt-0.5 size-4 accent-[var(--primary)]" />
        <span>
          <span className="font-medium">Acepta recibir promociones</span>
          <span className="block text-muted-foreground">
            Solo marcalo si el cliente lo autorizó expresamente. Se guarda la fecha del consentimiento.
            {initial?.marketing_consent_at ? ` Otorgado el ${new Date(initial.marketing_consent_at).toLocaleDateString("es-AR")}.` : ""}
          </span>
        </span>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <SubmitButton pending={pending}>{editing ? "Guardar cambios" : "Crear cliente"}</SubmitButton>
      </div>
    </form>
  );
}
