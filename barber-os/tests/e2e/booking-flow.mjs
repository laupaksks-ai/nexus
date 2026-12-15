// E2E de la Fase 2 contra el stack local de Supabase (auth, PostgREST y RLS reales).
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = process.env.E2E_SHOTS_DIR ?? "test-results/e2e";
mkdirSync(OUT, { recursive: true });
const stamp = Date.now();
const OWNER = { name: "Martín Dueño", email: `owner${stamp}@e2e.test`, password: "Prueba1234" };
const SLUG = `corte-fino-${String(stamp).slice(-5)}`;
const log = (...a) => console.log("•", ...a);
const errors = [];

function track(page, label) {
  page.on("pageerror", (e) => errors.push(`[${label}] pageerror ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`[${label}] console ${m.text()}`));
}
async function toast(page, re) {
  await page.getByText(re).first().waitFor({ timeout: 15000 });
}

const browser = await chromium.launch();
const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const op = await owner.newPage();
track(op, "owner");

// 1. Alta del dueño y de la barbería
await op.goto(`${BASE}/signup`);
await op.fill("#fullName", OWNER.name);
await op.fill("#email", OWNER.email);
await op.fill("#password", OWNER.password);
await op.check('input[name="acceptTerms"]');
await op.getByRole("button", { name: /crear cuenta/i }).click();
await op.waitForURL(/onboarding/, { timeout: 20000 });
log("signup ok →", op.url());
await op.fill("#name", "Corte Fino");
await op.fill("#slug", SLUG);
await op.fill("#phone", "11 4444 5555");
await op.fill("#city", "CABA");
await op.fill("#address", "Av. Corrientes 1234");
await op.getByRole("button", { name: /crear barbería/i }).click();
await op.waitForURL(/dashboard/, { timeout: 20000 });
log("tenant ok", SLUG);

// 2. Servicios
await op.goto(`${BASE}/services`);
for (const s of [
  { name: "Corte", dur: "40", buf: "10", price: "9000", dep: "0" },
  { name: "Barba", dur: "30", buf: "0", price: "6000", dep: "2000" },
]) {
  await op.getByRole("button", { name: /nuevo servicio/i }).click();
  const d = op.getByRole("dialog");
  await d.getByLabel("Nombre").fill(s.name);
  await d.getByLabel("Duración (min)").fill(s.dur);
  await d.getByLabel(/Margen posterior/).fill(s.buf);
  await d.getByLabel("Precio (ARS)").fill(s.price);
  await d.getByLabel(/Seña sugerida/).fill(s.dep);
  await d.getByRole("button", { name: /crear servicio/i }).click();
  await toast(op, /Servicio creado/);
  await d.waitFor({ state: "hidden" });
}
await op.getByText("Barba").first().waitFor();
log("services ok");
await op.screenshot({ path: `${OUT}/01-services.png`, fullPage: true });

// 3. Equipo: el dueño es barbero (creado en el onboarding)
await op.goto(`${BASE}/team`);
await op.screenshot({ path: `${OUT}/02-team.png`, fullPage: true });
await op.getByRole("link", { name: new RegExp(OWNER.name) }).click();
await op.waitForURL(/\/team\/[0-9a-f-]{36}/);
await op.getByLabel("Corte").check();
await op.getByLabel("Barba").check();
await op.getByRole("button", { name: "Guardar servicios" }).click();
await toast(op, /Servicios actualizados/);
const addHours = op.getByRole("button", { name: "Horario", exact: true });
const n = await addHours.count();
for (let i = 0; i < n; i++) await addHours.nth(i).click();
await op.getByRole("button", { name: "Descanso", exact: true }).first().click();
await op.getByRole("button", { name: "Guardar horario" }).click();
await toast(op, /Horario guardado/);
log("schedule ok", n, "days");
await op.screenshot({ path: `${OUT}/03-employee.png`, fullPage: true });

// Segundo barbero sin cuenta, solo cortes
await op.goto(`${BASE}/team`);
await op.getByRole("button", { name: /nuevo barbero/i }).click();
await op.getByRole("dialog").getByLabel("Nombre visible").fill("Lucas Navaja");
await op.getByRole("dialog").getByRole("button", { name: /agregar barbero/i }).click();
await op.waitForURL(/\/team\/[0-9a-f-]{36}/, { timeout: 15000 });
await op.getByLabel("Corte").check();
await op.getByRole("button", { name: "Guardar servicios" }).click();
await toast(op, /Servicios actualizados/);
const add2 = op.getByRole("button", { name: "Horario", exact: true });
const n2 = await add2.count();
for (let i = 0; i < n2; i++) await add2.nth(i).click();
await op.getByRole("button", { name: "Guardar horario" }).click();
await toast(op, /Horario guardado/);
log("second barber ok");

// Ajustes: sin anticipación mínima (para poder reservar hoy en el test)
await op.goto(`${BASE}/settings/booking`);
await op.selectOption("#bs-notice", "0");
await op.getByRole("button", { name: "Guardar ajustes" }).click();
await toast(op, /Ajustes de reservas guardados/);
await op.screenshot({ path: `${OUT}/04-booking-settings.png`, fullPage: true });

// 4. Reserva pública desde un celular, sin cuenta
const client = await browser.newContext({ ...devices["Pixel 5"] });
const cp = await client.newPage();
track(cp, "public");
await cp.goto(`${BASE}/b/${SLUG}`);
await cp.screenshot({ path: `${OUT}/05-public-services.png`, fullPage: true });
await cp.getByRole("button", { name: /^Corte/ }).click();
await cp.getByRole("button", { name: /Cualquiera/ }).click();
const dayButtons = cp.locator("button[aria-pressed]");
await dayButtons.nth(1).click(); // mañana
const slotButtons = cp.locator("button").filter({ hasText: /^\d{2}:\d{2}$/ });
await slotButtons.first().waitFor({ timeout: 15000 });
const firstTime = (await slotButtons.first().textContent()).trim();
await cp.screenshot({ path: `${OUT}/06-public-slots.png`, fullPage: true });
await slotButtons.first().click();
await cp.fill("#bk-name", "Ana Clienta");
await cp.fill("#bk-phone", "11 5555 0001");
await cp.check('input[name="accept_privacy"]');
await cp.check('input[name="marketing_consent"]');
await cp.screenshot({ path: `${OUT}/07-public-form.png`, fullPage: true });
await cp.getByRole("button", { name: "Confirmar turno" }).click();
await cp.getByText("¡Turno confirmado!").waitFor({ timeout: 15000 });
const manageHref = await cp.locator('a[href*="/turno/"]').getAttribute("href");
log("public booking ok at", firstTime, manageHref);
await cp.screenshot({ path: `${OUT}/08-public-confirmed.png`, fullPage: true });

// Mismo horario con "cualquiera": lo toma el otro barbero; un tercero ya no puede.
let secondHref = null;
async function bookSame(page, phone) {
  await page.goto(`${BASE}/b/${SLUG}`);
  await page.getByRole("button", { name: /^Corte/ }).click();
  await page.getByRole("button", { name: /Cualquiera/ }).click();
  await page.locator("button[aria-pressed]").nth(1).click();
  await page.locator("button").filter({ hasText: /^\d{2}:\d{2}$/ }).first().waitFor({ timeout: 15000 });
  const slot = page.locator("button").filter({ hasText: new RegExp(`^${firstTime}$`) });
  if ((await slot.count()) === 0) return "not-offered";
  await slot.click();
  await page.fill("#bk-name", "Otro Cliente");
  await page.fill("#bk-phone", phone);
  await page.check('input[name="accept_privacy"]');
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await page.getByText(/¡Turno confirmado!|no está disponible/).first().waitFor({ timeout: 15000 });
  if (!(await page.getByText("¡Turno confirmado!").count())) return "rejected";
  secondHref = await page.locator('a[href*="/turno/"]').getAttribute("href");
  return "booked";
}
const p2 = await client.newPage();
log("same slot, 2nd client:", await bookSame(p2, "11 5555 0002"));
const p3 = await client.newPage();
log("same slot, 3rd client:", await bookSame(p3, "11 5555 0003"));

// 5. Gestión por enlace: reprogramar
await cp.goto(`${BASE}${manageHref}`);
await cp.screenshot({ path: `${OUT}/09-manage.png`, fullPage: true });
await cp.getByRole("button", { name: "Reprogramar" }).click();
const rs = cp.locator("button").filter({ hasText: /^\d{2}:\d{2}$/ });
await rs.first().waitFor({ timeout: 15000 });
const newTime = (await rs.nth(2).textContent()).trim();
await rs.nth(2).click();
await toast(cp, /Turno reprogramado/);
log("rescheduled to", newTime);

// 6. Agenda del dueño: ver, cobrar, nuevo turno
const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
await op.goto(`${BASE}/agenda?date=${tomorrow}`);
await op.getByText("Ana Clienta").waitFor();
await op.screenshot({ path: `${OUT}/10-agenda.png`, fullPage: true });
const card = op.locator("article", { hasText: "Ana Clienta" });
await card.getByRole("button", { name: "Cobrar" }).click();

await op.getByRole("dialog").getByLabel("Propina (opcional)").fill("1000");
await op.getByRole("dialog").getByRole("button", { name: "Registrar cobro" }).click();
await toast(op, /Cobro registrado/);
await card.getByText("Completado").waitFor();
log("charge ok");

await op.getByRole("button", { name: /nuevo turno/i }).click();
const nd = op.getByRole("dialog");
await nd.getByRole("button", { name: /Cliente nuevo/ }).click();
await nd.getByLabel("Nombre").fill("Pedro Mostrador");
await nd.getByLabel("Teléfono").fill("11 6666 7777");
await nd.getByLabel("Servicio").selectOption({ label: "Barba · 30 min · $ 6.000" });
const ns = nd.locator("button").filter({ hasText: /^\d{2}:\d{2}$/ });
await ns.first().waitFor({ timeout: 15000 });
await ns.last().click();
await op.screenshot({ path: `${OUT}/11-new-appointment.png` });
await nd.getByRole("button", { name: "Agendar turno" }).click();
await toast(op, /Turno agendado/);
await op.getByText("Pedro Mostrador").waitFor();
log("staff appointment ok");

// 7. Clientes
await op.goto(`${BASE}/customers`);
await op.getByText("Ana Clienta").waitFor();
await op.screenshot({ path: `${OUT}/12-customers.png`, fullPage: true });
await op.getByRole("link", { name: /Ana Clienta/ }).click();
await op.getByText("Consentimiento de marketing otorgado").waitFor();
await op.screenshot({ path: `${OUT}/13-customer.png`, fullPage: true });
const csv = await op.request.get(`${BASE}/customers/export`);
const body = await csv.text();
log("csv", csv.status(), csv.headers()["content-type"], body.split("\r\n").length - 1, "rows");

// 8. Un turno ya cobrado no se puede cancelar online; el del segundo cliente sí.
await cp.goto(`${BASE}${manageHref}`);
await cp.getByText("Completado").waitFor();
log("completed appointment shows no actions:", (await cp.getByRole("button", { name: "Cancelar turno" }).count()) === 0);
await cp.goto(`${BASE}${secondHref}`);
await cp.getByRole("button", { name: "Cancelar turno" }).click();
await cp.getByRole("button", { name: /Sí, cancelar/ }).click();
await toast(cp, /Turno cancelado/);
await cp.getByText("Cancelado").first().waitFor();
await cp.screenshot({ path: `${OUT}/14-cancelled.png`, fullPage: true });
log("public cancel ok");

// 9. Vista móvil del dueño (agenda)
const ownerMobile = await browser.newContext({ ...devices["Pixel 5"], storageState: await owner.storageState() });
const om = await ownerMobile.newPage();
track(om, "owner-mobile");
await om.goto(`${BASE}/agenda?date=${tomorrow}`);
await om.getByText("Pedro Mostrador").waitFor();
await om.screenshot({ path: `${OUT}/15-agenda-mobile.png`, fullPage: true });
await om.goto(`${BASE}/team`);
await om.screenshot({ path: `${OUT}/16-team-mobile.png`, fullPage: true });

await browser.close();
console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no console/page errors");
if (errors.length) process.exitCode = 1;
