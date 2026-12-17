import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createOwner, createProduct, login, type Owner } from "./support";

const PAGES = [
  "/dashboard",
  "/pos",
  "/sales",
  "/cash",
  "/products",
  "/products/new",
  "/inventory",
  "/purchases",
  "/purchases/new",
  "/suppliers",
  "/finance",
  "/statistics",
  "/ai",
  "/notifications",
  "/settings",
];

let owner: Owner;
test.beforeAll(async () => {
  owner = await createOwner("Kiosco Accesible");
  await createProduct(owner, { name: "Alfajor de chocolate", cost: 500, price: 900, stock: 1 });
});

for (const theme of ["dark", "light"] as const) {
  test.describe(`accesibilidad (${theme === "dark" ? "oscuro" : "claro"})`, () => {
    test.use({ colorScheme: theme });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("kn-theme", t), theme);
    });

    test("login sin violaciones graves", async ({ page }) => {
      await page.goto("/login");
      const r = await audit(page);
      expect(serious(r.violations)).toEqual([]);
    });

    for (const path of PAGES) {
      test(`${path} sin violaciones graves`, async ({ page }) => {
        await login(page, owner.email);
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const r = await audit(page);
        expect(serious(r.violations)).toEqual([]);
      });
    }
  });
}

function serious(violations: { id: string; impact?: string | null; nodes: { target: unknown[] }[] }[]) {
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`);
}

/** axe-core con las reglas WCAG 2.1 A y AA. */
function audit(page: Page) {
  // @axe-core/playwright tipa contra playwright-core; la instancia es la misma.
  return new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
}
