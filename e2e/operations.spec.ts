import { expect, test } from "@playwright/test";
import { createOwner, login, money, rest, stockOf, type Owner } from "./support";

test.describe.configure({ mode: "serial" });

test.describe("operación diaria: producto, caja, venta, anulación y cierre", () => {
  let owner: Owner;
  let productId: string;
  const barcode = `779${Date.now().toString().slice(-10)}`;

  test.beforeAll(async () => {
    owner = await createOwner("Kiosco Operación");
  });

  test.beforeEach(async ({ page }) => {
    await login(page, owner.email);
  });

  test("alta de producto con stock inicial", async ({ page }) => {
    await page.goto("/products/new");
    await page.getByLabel("Nombre", { exact: true }).fill("Gaseosa cola 500 ml");
    await page.getByLabel("Código de barras").fill(barcode);
    await page.getByLabel("Costo").fill("1000");
    await page.getByLabel("Precio de venta").fill("1500");
    await page.getByLabel("Stock inicial").fill("10");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page).not.toHaveURL(/\/products\/new/);
    const [p] = await rest<{ id: string }[]>(owner.token, `products?barcode=eq.${barcode}&select=id`);
    productId = p.id;
    expect(await stockOf(owner, productId)).toBe(10);
    await page.goto("/products");
    await expect(page.getByText("Gaseosa cola 500 ml").first()).toBeVisible();
  });

  test("apertura de caja", async ({ page }) => {
    await page.goto("/cash");
    await page.getByLabel("Efectivo inicial (cambio)").fill("5000");
    await page.getByRole("button", { name: "Abrir caja" }).click();
    await expect(page.getByRole("button", { name: "Cerrar caja" })).toBeVisible();
  });

  test("venta con lector (2*código), cobro en efectivo y vuelto", async ({ page }) => {
    await page.goto("/pos");
    const search = page.getByLabel("Buscar producto o escanear código");
    await search.fill(`2*${barcode}`);
    await search.press("Enter");
    await expect(page.getByLabel("Cantidad de Gaseosa cola 500 ml")).toHaveValue(/^2/);
    await page.getByRole("button", { name: /^Cobrar/ }).click();
    await expect(page.getByRole("heading", { name: `Cobrar ${money(3000)}` })).toBeVisible();
    await page.getByLabel("Paga con").fill("5000");
    await page.getByRole("button", { name: "Confirmar venta" }).click();
    await expect(page.getByRole("heading", { name: /Venta #\d+ registrada/ })).toBeVisible();
    await expect(page.getByText(money(2000))).toBeVisible();
    expect(await stockOf(owner, productId)).toBe(8);
  });

  test("anulación con motivo: repone stock y devuelve el efectivo", async ({ page }) => {
    const [sale] = await rest<{ id: string; number: number }[]>(owner.token, "sales?select=id,number&order=created_at.desc&limit=1");
    await page.goto("/sales");
    await page.locator(`a[href="/sales/${sale.id}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/sales/${sale.id}`));
    await page.getByRole("button", { name: "Anular venta" }).click();
    await page.getByPlaceholder("Motivo de la anulación (obligatorio)").fill("El cliente se arrepintió");
    await page.getByRole("button", { name: "Anular", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Anular venta" })).toHaveCount(0);
    await expect(page.getByText(/El cliente se arrepintió/)).toBeVisible();
    expect(await stockOf(owner, productId)).toBe(10);
    const [s] = await rest<{ status: string }[]>(owner.token, `sales?id=eq.${sale.id}&select=status`);
    expect(s.status).toBe("cancelled");
  });

  test("arqueo y cierre de caja sin diferencia", async ({ page }) => {
    await page.goto("/cash");
    await expect(page.getByText(money(5000)).first()).toBeVisible();
    await page.getByRole("button", { name: "Cerrar caja" }).click();
    // Conteo por billetes: 2 × $2.000 + 2 × $500 = $5.000
    await page.getByLabel("Billetes de 2000", { exact: true }).fill("2");
    await page.getByLabel("Billetes de 500", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Confirmar cierre" }).click();
    await expect(page.getByRole("button", { name: "Abrir caja" })).toBeVisible();
    const [s] = await rest<{ difference: string; status: string }[]>(owner.token, "cash_sessions?select=difference,status&order=opened_at.desc&limit=1");
    expect(s.status).toBe("closed");
    expect(Number(s.difference)).toBe(0);
  });
});
