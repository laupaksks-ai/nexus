import { expect, type Page } from "@playwright/test";
import { ANON_KEY } from "./keys";

export const API = "http://localhost:54321";
export const PASSWORD = "Prueba1234";

export interface Owner {
  email: string;
  token: string;
  userId: string;
  orgId: string;
}

/** Usuario nuevo (vía GoTrue, autoconfirmado) con su propio comercio. */
export async function createOwner(name = "Kiosco E2E"): Promise<Owner> {
  const email = `duenio-${Date.now()}-${Math.floor(Math.random() * 1e6)}@kiosco.test`;
  const res = await fetch(`${API}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, data: { full_name: "Dueño E2E" } }),
  });
  const auth = await res.json();
  if (!auth.access_token) throw new Error(`signup: ${JSON.stringify(auth)}`);
  const slug = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const orgId = await rpc<string>(auth.access_token, "create_organization", { p_name: name, p_slug: slug });
  return { email, token: auth.access_token, userId: auth.user.id, orgId };
}

export async function rest<T = unknown>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: ANON_KEY, authorization: `Bearer ${token}`, "content-type": "application/json", prefer: "return=representation", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

export const rpc = <T>(token: string, fn: string, args: Record<string, unknown>) => rest<T>(token, `rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

/** Producto con stock inicial, cargado por API (las pruebas de producto usan la interfaz). */
export async function createProduct(o: Owner, p: { name: string; barcode?: string; cost: number; price: number; stock: number }) {
  const [row] = await rest<{ id: string }[]>(o.token, "products", {
    method: "POST",
    body: JSON.stringify({ org_id: o.orgId, name: p.name, barcode: p.barcode ?? null, cost_price: p.cost, sale_price: p.price, min_stock: 2 }),
  });
  if (p.stock > 0) await rpc(o.token, "adjust_stock", { p_org: o.orgId, p_product: row.id, p_type: "entry", p_quantity: p.stock, p_reason: "Stock inicial" });
  return row.id;
}

export async function stockOf(o: Owner, productId: string): Promise<number> {
  const [row] = await rest<{ stock: string }[]>(o.token, `products?id=eq.${productId}&select=stock`);
  return Number(row.stock);
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: /ingresar|iniciar sesión|entrar/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/** "$ 1.234,50" → texto con espacio duro que usa Intl en es-AR. */
export const money = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(n).replace(/\u00a0/g, " ");
