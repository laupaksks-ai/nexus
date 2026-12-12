"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { LocateFixed, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { ESTABLISHMENT_KIND } from "@/lib/labels";
import { saveEstablishmentAction } from "@/modules/establishments/actions";
import type { Establishment } from "@/types/domain";

export function EstablishmentDialog({ establishment, trigger }: { establishment?: Establishment; trigger?: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const latRef = useRef<HTMLInputElement>(null);
  const lngRef = useRef<HTMLInputElement>(null);
  const [locating, setLocating] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(saveEstablishmentAction.bind(null, establishment?.id ?? null), {
    onSuccess: (d) => {
      setOpen(false);
      if (!establishment) router.push(`/establishments/${d.id}`);
      router.refresh();
    },
  });

  function locate() {
    if (!navigator.geolocation) return toast.error("Este dispositivo no permite obtener la ubicación.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (latRef.current) latRef.current.value = pos.coords.latitude.toFixed(6);
        if (lngRef.current) lngRef.current.value = pos.coords.longitude.toFixed(6);
        setLocating(false);
        toast.success(`Ubicación obtenida (precisión ±${Math.round(pos.coords.accuracy)} m).`);
      },
      () => {
        setLocating(false);
        toast.error("No se pudo obtener la ubicación. Revisá los permisos del navegador.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  const e = establishment;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setFieldErrors({});
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> Nuevo establecimiento
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{e ? "Editar establecimiento" : "Nuevo establecimiento"}</DialogTitle>
          <DialogDescription>Las coordenadas se usan en el mapa sanitario. Los usuarios de solo consulta ven ubicaciones aproximadas.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label="Nombre *" htmlFor="est-name" error={fieldErrors.name}>
            <Input id="est-name" name="name" required maxLength={120} defaultValue={e?.name} />
          </FormField>
          <FormField label="Tipo *" htmlFor="est-kind" error={fieldErrors.kind}>
            <NativeSelect id="est-kind" name="kind" defaultValue={e?.kind ?? "campo"}>
              {Object.entries(ESTABLISHMENT_KIND).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Dirección" htmlFor="est-address" error={fieldErrors.address}>
            <Input id="est-address" name="address" maxLength={200} defaultValue={e?.address ?? ""} />
          </FormField>
          <FormField label="Localidad" htmlFor="est-locality" error={fieldErrors.locality}>
            <Input id="est-locality" name="locality" maxLength={120} defaultValue={e?.locality ?? ""} />
          </FormField>
          <FormField label="Zona / sector sanitario" htmlFor="est-zone" error={fieldErrors.zone} hint="Agrupa establecimientos en el mapa y las estadísticas.">
            <Input id="est-zone" name="zone" maxLength={80} defaultValue={e?.zone ?? ""} placeholder="Ej.: Zona Norte" />
          </FormField>
          <FormField label="N.º de registro (RENSPA u otro)" htmlFor="est-reg" error={fieldErrors.registry_number}>
            <Input id="est-reg" name="registry_number" maxLength={60} defaultValue={e?.registry_number ?? ""} />
          </FormField>
          <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 sm:col-span-2">
            <FormField label="Latitud" htmlFor="est-lat" error={fieldErrors.latitude}>
              <Input ref={latRef} id="est-lat" name="latitude" inputMode="decimal" defaultValue={e?.latitude ?? ""} placeholder="-34.603700" />
            </FormField>
            <FormField label="Longitud" htmlFor="est-lng" error={fieldErrors.longitude}>
              <Input ref={lngRef} id="est-lng" name="longitude" inputMode="decimal" defaultValue={e?.longitude ?? ""} placeholder="-58.381600" />
            </FormField>
            <Button type="button" variant="outline" onClick={locate} disabled={locating} aria-label="Usar mi ubicación actual">
              <LocateFixed className={locating ? "animate-pulse" : undefined} />
              <span className="hidden sm:inline">Mi ubicación</span>
            </Button>
          </div>
          <FormField label="Responsable" htmlFor="est-resp" error={fieldErrors.responsible_name}>
            <Input id="est-resp" name="responsible_name" maxLength={120} defaultValue={e?.responsible_name ?? ""} />
          </FormField>
          <FormField label="Teléfono" htmlFor="est-phone" error={fieldErrors.phone}>
            <Input id="est-phone" name="phone" type="tel" maxLength={40} defaultValue={e?.phone ?? ""} />
          </FormField>
          <FormField label="Notas" htmlFor="est-notes" error={fieldErrors.notes} className="sm:col-span-2">
            <Textarea id="est-notes" name="notes" maxLength={2000} rows={2} defaultValue={e?.notes ?? ""} />
          </FormField>
          {e ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="active" defaultChecked={e.active} className="size-4 accent-[var(--primary)]" />
              Activo (los inactivos no se ofrecen al registrar animales nuevos)
            </label>
          ) : null}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>{e ? "Guardar" : "Crear"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
