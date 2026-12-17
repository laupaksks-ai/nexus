import { expect, test } from "@playwright/test";
import { createOwner, createProduct, login } from "./support";

test("en el celular: navegación inferior, punto de venta y sin desborde horizontal", async ({ page }) => {
  const owner = await createOwner("Kiosco Celular");
  await createProduct(owner, { name: "Agua mineral 500 ml", barcode: "7790000000024", cost: 300, price: 600, stock: 12 });
  await login(page, owner.email);

  for (const path of ["/dashboard", "/pos", "/products", "/cash", "/statistics", "/purchases/new"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `desborde horizontal en ${path}`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/celular${path.replaceAll("/", "-")}.png` });
  }

  await page.goto("/pos");
  await page.getByLabel("Efectivo inicial (cambio)").fill("2000");
  await page.getByRole("button", { name: "Abrir caja" }).click();
  const search = page.getByLabel("Buscar producto o escanear código");
  await search.fill("agua");
  await page.getByRole("option").first().click();
  await expect(page.getByLabel("Cantidad de Agua mineral 500 ml")).toBeVisible();
  await page.getByRole("button", { name: /^Cobrar/ }).click();
  await page.getByRole("button", { name: "Confirmar venta" }).click();
  await expect(page.getByRole("heading", { name: /Venta #\d+ registrada/ })).toBeVisible();
});
