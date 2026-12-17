import { expect, test } from "@playwright/test";
import { createOwner, createProduct, login, rest, stockOf } from "./support";

test("venta completa solo con teclado (lector + F4 + Enter)", async ({ page }) => {
  const owner = await createOwner("Kiosco Teclado");
  const product = await createProduct(owner, { name: "Chicle menta", barcode: "7790000000017", cost: 100, price: 250, stock: 20 });
  await rest(owner.token, "rpc/open_cash_session", {
    method: "POST",
    body: JSON.stringify({ p_org: owner.orgId, p_register: (await rest<{ id: string }[]>(owner.token, "cash_registers?select=id"))[0].id, p_opening_amount: 1000 }),
  });
  await login(page, owner.email);
  await page.goto("/pos");

  // El buscador queda enfocado al entrar: se puede escanear directamente.
  await expect(page.getByLabel("Buscar producto o escanear código")).toBeFocused();
  await page.keyboard.type("7790000000017");
  await page.keyboard.press("Enter");
  await page.keyboard.type("3*7790000000017");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Cantidad de Chicle menta")).toHaveValue(/^4/);

  await page.keyboard.press("F4");
  await expect(page.getByRole("dialog")).toBeVisible();
  // "Paga con" recibe el foco: Enter sin escribir monto cobra el importe exacto.
  await expect(page.getByLabel("Paga con")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /Venta #\d+ registrada/ })).toBeVisible();
  await page.keyboard.press("Enter"); // "Nueva venta" tiene el foco
  await expect(page.getByLabel("Buscar producto o escanear código")).toBeFocused();
  expect(await stockOf(owner, product)).toBe(16);
});

test("el enlace para saltar al contenido es el primer foco", async ({ page }) => {
  const owner = await createOwner();
  await login(page, owner.email);
  await page.goto("/sales");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Saltar al contenido" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#contenido")).toBeFocused();
});
