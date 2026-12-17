import { expect, test } from "@playwright/test";
import { createOwner, login, PASSWORD } from "./support";

test.describe("acceso", () => {
  test("registro, alta del comercio y llegada al dashboard", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Nombre y apellido").fill("Ana Dueña");
    await page.getByLabel("Correo electrónico").fill(`ana-${Date.now()}@kiosco.test`);
    await page.getByLabel("Contraseña").fill(PASSWORD);
    await page.getByRole("button", { name: /crear cuenta/i }).click();
    await expect(page).toHaveURL(/\/onboarding/);
    await page.getByLabel("Nombre del comercio").fill("Kiosco La Esquina");
    await page.getByRole("button", { name: /crear comercio|continuar|crear/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /hola, ana/i })).toBeVisible();
    await expect(page.getByText("Kiosco La Esquina").first()).toBeVisible();
  });

  test("rutas privadas piden sesión y la contraseña incorrecta se rechaza", async ({ page }) => {
    const owner = await createOwner();
    await page.goto("/sales");
    await expect(page).toHaveURL(/\/login\?next=%2Fsales/);
    await page.getByLabel("Correo electrónico").fill(owner.email);
    await page.getByLabel("Contraseña").fill("Incorrecta123");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page.getByText(/correo o contraseña|incorrect/i).first()).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    await login(page, owner.email);
  });

  test("un usuario no ve datos de otro comercio", async ({ page }) => {
    const a = await createOwner("Kiosco A");
    const b = await createOwner("Kiosco B");
    const { createProduct } = await import("./support");
    await createProduct(b, { name: "Producto secreto de B", cost: 10, price: 20, stock: 5 });
    await login(page, a.email);
    await page.goto("/products?q=secreto");
    await expect(page.getByText("Producto secreto de B")).toHaveCount(0);
  });
});
