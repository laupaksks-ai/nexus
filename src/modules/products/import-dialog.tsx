"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { importProductsAction, type ImportSummary } from "@/modules/products/actions";

const TEMPLATE = "\uFEFFCódigo;Código de barras;Nombre;Categoría;Marca;Unidad;Costo;Precio venta;Stock;Stock mínimo;Proveedor;Vencimiento\r\n;7790000000001;Gaseosa cola 500 ml (ejemplo);Bebidas;Marca;Unidad;1000;1500;24;6;Proveedor;31/12/2027\r\n";

export function ImportProductsDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const { run, pending } = useServerAction(importProductsAction, {
    onSuccess: (data) => {
      setResult(data);
      router.refresh();
    },
  });

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setFile(null);
          setResult(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileUp /> Importar CSV
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar productos</DialogTitle>
          <DialogDescription>
            Subí una planilla CSV (Excel → Guardar como → CSV). Columnas obligatorias: <strong>Nombre</strong> y <strong>Precio venta</strong>. Si el código o el código de
            barras ya existe, se actualizan sus datos y precios (el stock no se modifica); si no, se crea el producto y la columna Stock se carga como ingreso inicial.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="grid gap-3 text-sm">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Nuevos" value={result.created} />
              <Stat label="Actualizados" value={result.updated} />
              <Stat label="Con errores" value={result.skipped} />
            </div>
            {result.errors.length ? (
              <ul className="max-h-48 overflow-y-auto rounded-lg border border-border p-2 text-xs scrollbar-thin">
                {result.errors.map((e) => (
                  <li key={`${e.row}-${e.message}`} className="py-0.5">
                    <span className="font-medium">Fila {e.row}:</span> {e.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-3">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm hover:border-primary/50">
              <FileUp className="size-6 text-muted-foreground" />
              <span>{file ? file.name : "Elegí el archivo .csv"}</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <a href={templateHref} download="plantilla-productos.csv" className="text-xs text-primary underline-offset-4 hover:underline">
              Descargar plantilla de ejemplo
            </a>
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => setOpen(false)}>Listo</Button>
          ) : (
            <Button
              disabled={!file || pending}
              onClick={async () => {
                if (!file) return;
                if (file.size > 3_000_000) {
                  setResult({ created: 0, updated: 0, skipped: 0, errors: [{ row: 0, message: "El archivo supera los 3 MB." }] });
                  return;
                }
                await run(await file.text());
              }}
            >
              {pending ? <Loader2 className="animate-spin" /> : <FileUp />}
              {pending ? "Importando…" : "Importar"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border px-2 py-3">
      <p className="text-xl font-semibold tabular">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
