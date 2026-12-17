import { expect, test } from "@playwright/test";
import { createOwner, createProduct, login, money, rest, stockOf } from "./support";

test("compra recibida con pago parcial: suma stock y deja deuda con el proveedor", async ({ page }) => {
  const owner = await createOwner("Kiosco Compras");
  const [supplier] = await rest<{ id: string }[]>(owner.token, "suppliers", { method: "POST", body: JSON.stringify({ org_id: owner.orgId, name: "Distribuidora Norte" }) });
  const product = await createProduct(owner, { name: "Yerba mate 1 kg", cost: 1800, price: 2900, stock: 5 });

  await login(page, owner.email);
  await page.goto("/purchases/new");
  await page.getByLabel("Proveedor").selectOption(supplier.id);
  await page.getByLabel("Buscar producto", { exact: true }).fill("yerba");
  await page.getByRole("button", { name: /Yerba mate 1 kg/ }).click();
  await page.getByLabel("Cantidad").fill("12");
  await page.getByLabel("Costo unitario").fill("2000");
  await expect(page.getByText(money(24000)).first()).toBeVisible();
  await page.getByLabel("Pago", { exact: true }).selectOption("partial");
  await page.getByLabel("Importe pagado").fill("10000");
  await page.getByLabel("Medio de pago").selectOption({ label: "Transferencia" });
  await page.getByRole("button", { name: "Registrar compra" }).click();
  await expect(page).toHaveURL(/\/purchases\/[0-9a-f-]{36}/);

  expect(await stockOf(owner, product)).toBe(17);
  const [p] = await rest<{ total: string; paid_amount: string; balance: string; status: string }[]>(owner.token, "purchases?select=total,paid_amount,balance,status");
  expect(p).toMatchObject({ status: "received" });
  expect(Number(p.total)).toBe(24000);
  expect(Number(p.balance)).toBe(14000);

  await page.goto("/suppliers");
  await expect(page.getByText(money(14000)).first()).toBeVisible();
});
