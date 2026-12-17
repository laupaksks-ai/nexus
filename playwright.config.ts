import { defineConfig, devices } from "@playwright/test";

/**
 * Pruebas de punta a punta contra la app real y un Supabase local mínimo
 * (Postgres + GoTrue + PostgREST en Docker, ver scripts/e2e.sh).
 * Correr con: npm run e2e
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    locale: "es-AR",
    timezoneId: "America/Argentina/Cordoba",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: [
    { command: "node e2e/gateway.mjs", port: 54321, reuseExistingServer: true },
    { command: "npx next start -p 3000", port: 3000, reuseExistingServer: true, timeout: 60_000 },
  ],
});
