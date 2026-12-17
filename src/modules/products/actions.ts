"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { normalizeHeader, parseCsv } from "@/lib/csv";
import { dbErrorMessage, fail, type ActionResult } from "@/lib/errors";
import { parseAmount } from "@/lib/format";
import { formObject } from "@/lib/form";
import { initialStockSchema, productSchema, uuid } from "@/lib/validation/schemas";

function revalidateCatalog(id?: string) {
  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  if (id) revalidatePath(`/products/${id}`);
}

/**
 * Alta o edición de producto. El stock nunca se edita acá: en el alta se
 * registra como movimiento "Ingreso" (stock inicial) y después solo cambia con
 * ventas, compras o ajustes de inventario.
 */
export async function saveProductAction(id: string | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("products:manage");
    const raw = formObject(formData);
    const input = productSchema.parse(raw);
    // Sin permiso para ver costos no se puede pisar el costo existente.
    const { cost_price, code, ...rest } = input;
    const viewCost = can(ctx, "products:view_cost");
    // Código vacío: en el alta se genera solo (P-00001…); en la edición se conserva.
    const values = { ...rest, ...(code ? { code } : {}), ...(viewCost ? { cost_price } : {}) };

    if (id) {
      const pid = uuid.parse(id);
      const { error } = await ctx.supabase.from("products").update(values).eq("org_id", ctx.org.id).eq("id", pid);
      if (error) throw error;
      revalidateCatalog(pid);
      return { ok: true, data: { id: pid }, message: "Producto actualizado." };
    }

    const { data, error } = await ctx.supabase
      .from("products")
      .insert({ ...values, org_id: ctx.org.id })
      .select("id")
      .single();
    if (error) throw error;
    const newId = (data as { id: string }).id;

    const stock = initialStockSchema.parse(raw);
    let message = "Producto creado.";
    if (stock.initial_stock && stock.initial_stock > 0) {
      if (!can(ctx, "inventory:adjust")) {
        message = "Producto creado sin stock: no tenés permiso para cargar inventario.";
      } else {
        const { error: stockError } = await ctx.supabase.rpc("adjust_stock", {
          p_org: ctx.org.id,
          p_product: newId,
          p_type: "entry",
          p_quantity: stock.initial_stock,
          p_reason: "Stock inicial",
          p_unit_cost: viewCost ? cost_price : null,
          p_lot_code: null,
          p_expires_on: stock.expires_on,
        });
        message = stockError ? `Producto creado, pero no se pudo cargar el stock inicial: ${dbErrorMessage(stockError)}` : "Producto creado con su stock inicial.";
      }
    }
    revalidateCatalog(newId);
    return { ok: true, data: { id: newId }, message };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleProductAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    const pid = uuid.parse(id);
    const { error } = await ctx.supabase.from("products").update({ active }).eq("org_id", ctx.org.id).eq("id", pid);
    if (error) throw error;
    revalidateCatalog(pid);
    return { ok: true, data: undefined, message: active ? "Producto activado." : "Producto dado de baja: ya no aparece en el punto de venta." };
  } catch (e) {
    return fail(e);
  }
}

/** Solo se pueden eliminar productos sin historial; el resto se da de baja. */
export async function deleteProductAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    const pid = uuid.parse(id);
    const { count } = await ctx.supabase.from("stock_movements").select("id", { count: "exact", head: true }).eq("product_id", pid);
    if (count) return { ok: false, error: "El producto tiene movimientos registrados: para conservar el historial, dalo de baja en lugar de eliminarlo." };
    const { error } = await ctx.supabase.from("products").delete().eq("org_id", ctx.org.id).eq("id", pid);
    if (error) throw error;
    revalidateCatalog();
    return { ok: true, data: undefined, message: "Producto eliminado." };
  } catch (e) {
    return fail(e);
  }
}

// --- Importación CSV -----------------------------------------------------------------

const MAX_IMPORT_ROWS = 2000;

/** Encabezados aceptados (normalizados) → campo. Coinciden con los de la exportación. */
const HEADER_MAP: Record<string, string> = {
  codigo: "code",
  codigo_interno: "code",
  code: "code",
  codigo_de_barras: "barcode",
  barcode: "barcode",
  ean: "barcode",
  nombre: "name",
  producto: "name",
  name: "name",
  categoria: "category",
  marca: "brand",
  descripcion: "description",
  unidad: "unit",
  costo: "cost_price",
  precio_costo: "cost_price",
  precio_de_costo: "cost_price",
  precio: "sale_price",
  precio_venta: "sale_price",
  precio_de_venta: "sale_price",
  stock: "stock",
  stock_inicial: "stock",
  stock_minimo: "min_stock",
  proveedor: "supplier",
  vencimiento: "expires_on",
  activo: "active",
};

const UNIT_ALIASES: Record<string, string> = { unidad: "unit", u: "unit", unit: "unit", kg: "kg", kilogramo: "kg", l: "l", litro: "l", lt: "l" };

export interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

function parseDateCell(v: string): string | null | undefined {
  if (!v) return null;
  const ar = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (ar) return `${ar[3]}-${ar[2].padStart(2, "0")}-${ar[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return undefined;
}

/**
 * Importa productos desde CSV. Si el código interno o el código de barras ya
 * existe, actualiza el producto (sin tocar el stock); si no, lo crea y registra
 * la columna Stock como ingreso inicial. Las categorías y proveedores se crean
 * si no existen.
 */
export async function importProductsAction(csvText: string): Promise<ActionResult<ImportSummary>> {
  try {
    const ctx = await authorize("products:manage");
    if (typeof csvText !== "string" || csvText.length > 3_000_000) return { ok: false, error: "El archivo es demasiado grande (máximo 3 MB)." };
    const rows = parseCsv(csvText);
    if (rows.length < 2) return { ok: false, error: "El archivo no tiene filas de productos." };
    if (rows.length - 1 > MAX_IMPORT_ROWS) return { ok: false, error: `Podés importar hasta ${MAX_IMPORT_ROWS} productos por archivo.` };

    const headers = rows[0].map((h) => HEADER_MAP[normalizeHeader(h)] ?? null);
    if (!headers.includes("name") || !headers.includes("sale_price")) {
      return { ok: false, error: "El archivo debe tener al menos las columnas Nombre y Precio venta." };
    }
    const viewCost = can(ctx, "products:view_cost");
    const canStock = can(ctx, "inventory:adjust");

    const [{ data: products }, { data: categories }, { data: suppliers }] = await Promise.all([
      ctx.supabase.from("products").select("id, code, barcode").eq("org_id", ctx.org.id),
      ctx.supabase.from("categories").select("id, name").eq("org_id", ctx.org.id),
      ctx.supabase.from("suppliers").select("id, name").eq("org_id", ctx.org.id),
    ]);
    const byCode = new Map((products ?? []).map((p) => [String(p.code).toLowerCase(), p.id as string]));
    const byBarcode = new Map((products ?? []).filter((p) => p.barcode).map((p) => [String(p.barcode), p.id as string]));
    const catIds = new Map((categories ?? []).map((c) => [String(c.name).trim().toLowerCase(), c.id as string]));
    const supIds = new Map((suppliers ?? []).map((s) => [String(s.name).trim().toLowerCase(), s.id as string]));

    async function refId(kind: "categories" | "suppliers", map: Map<string, string>, name: string): Promise<string | null> {
      const key = name.trim().toLowerCase();
      if (!key) return null;
      const hit = map.get(key);
      if (hit) return hit;
      if (kind === "suppliers" && !can(ctx, "suppliers:manage")) return null;
      const { data, error } = await ctx.supabase.from(kind).insert({ org_id: ctx.org.id, name: name.trim().slice(0, kind === "categories" ? 60 : 100) }).select("id").single();
      if (error) throw error;
      map.set(key, (data as { id: string }).id);
      return (data as { id: string }).id;
    }

    const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };
    for (let i = 1; i < rows.length; i++) {
      const line = i + 1;
      const rec: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (h) rec[h] = rows[i][idx] ?? "";
      });
      try {
        const unit = UNIT_ALIASES[normalizeHeader(rec.unit ?? "unidad")] ?? "unit";
        const parsed = productSchema.safeParse({
          name: rec.name,
          code: rec.code ?? "",
          barcode: rec.barcode ?? "",
          brand: rec.brand ?? "",
          description: rec.description ?? "",
          unit,
          cost_price: rec.cost_price ?? "0",
          sale_price: rec.sale_price,
          min_stock: rec.min_stock ?? "0",
          tracks_expiry: rec.expires_on ? "on" : undefined,
          active: rec.active && /^(no|0|false|inactivo)$/i.test(rec.active) ? undefined : "on",
        });
        if (!parsed.success) {
          summary.errors.push({ row: line, message: parsed.error.issues[0]?.message ?? "Datos inválidos." });
          continue;
        }
        const values: Record<string, unknown> = { ...parsed.data };
        delete values.image_url;
        delete values.category_id;
        delete values.supplier_id;
        if (!viewCost) delete values.cost_price;
        if (!rec.code) delete values.code; // se genera automáticamente
        if (rec.category !== undefined) values.category_id = await refId("categories", catIds, rec.category);
        if (rec.supplier !== undefined && rec.supplier.trim()) values.supplier_id = await refId("suppliers", supIds, rec.supplier);

        const existing = (parsed.data.barcode && byBarcode.get(parsed.data.barcode)) || (rec.code && byCode.get(rec.code.toLowerCase())) || null;
        if (existing) {
          const { error } = await ctx.supabase.from("products").update(values).eq("org_id", ctx.org.id).eq("id", existing);
          if (error) throw error;
          summary.updated++;
          continue;
        }
        const { data, error } = await ctx.supabase
          .from("products")
          .insert({ ...values, org_id: ctx.org.id })
          .select("id, code, barcode")
          .single();
        if (error) throw error;
        const created = data as { id: string; code: string; barcode: string | null };
        byCode.set(created.code.toLowerCase(), created.id);
        if (created.barcode) byBarcode.set(created.barcode, created.id);
        summary.created++;

        const qty = rec.stock ? parseAmount(rec.stock) : 0;
        if (qty && qty > 0) {
          if (!canStock) {
            summary.errors.push({ row: line, message: "Creado sin stock: no tenés permiso para cargar inventario." });
          } else {
            const expires = parseDateCell(rec.expires_on ?? "");
            const { error: e2 } = await ctx.supabase.rpc("adjust_stock", {
              p_org: ctx.org.id,
              p_product: created.id,
              p_type: "entry",
              p_quantity: qty,
              p_reason: "Stock inicial (importación)",
              p_unit_cost: viewCost ? parsed.data.cost_price : null,
              p_lot_code: null,
              p_expires_on: expires ?? null,
            });
            if (e2) summary.errors.push({ row: line, message: `Creado, pero sin stock inicial: ${dbErrorMessage(e2)}` });
          }
        }
      } catch (err) {
        summary.errors.push({ row: line, message: dbErrorMessage(err as { message?: string; code?: string }) });
      }
    }
    summary.skipped = summary.errors.filter((e) => !e.message.startsWith("Creado")).length;
    revalidateCatalog();
    return {
      ok: true,
      data: summary,
      message: `Importación terminada: ${summary.created} nuevos, ${summary.updated} actualizados${summary.skipped ? `, ${summary.skipped} con errores` : ""}.`,
    };
  } catch (e) {
    return fail(e);
  }
}
