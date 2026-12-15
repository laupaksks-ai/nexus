export const SLUG_RE = /^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$/;

/** "Barbería Don Pepe!" → "barberia-don-pepe" */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

/** Slugs reservados para rutas de la aplicación. */
export const RESERVED_SLUGS = new Set([
  "admin", "api", "app", "auth", "dashboard", "login", "signup", "settings", "setup", "onboarding",
  "invite", "demo", "www", "barberos", "barber-os", "soporte", "help", "privacidad", "terminos",
]);
