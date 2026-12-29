const PRODUCTION_WORKSHOP_ORIGIN = "https://app.mydetailos.com";

function normalizeOrigin(value: string | undefined): string {
  return (value ?? "").trim().replace(/\/+$/, "");
}

function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin);
}

/**
 * Workshop app origin for password-reset links.
 * FRONTEND_ORIGIN is a CORS list, so its first entry may be localhost or the marketing site.
 */
export function resolvePasswordResetOrigin(opts: {
  frontendOrigin: string | undefined;
  workshopAppOrigin?: string | undefined;
  isProduction: boolean;
}): string {
  const explicit = normalizeOrigin(opts.workshopAppOrigin);
  if (explicit && !(opts.isProduction && isLocalOrigin(explicit))) return explicit;

  const origins = (opts.frontendOrigin ?? "").split(",").map(normalizeOrigin).filter(Boolean);
  const workshop = origins.find((origin) => origin.toLowerCase() === PRODUCTION_WORKSHOP_ORIGIN);
  if (workshop) return workshop;

  if (opts.isProduction) return PRODUCTION_WORKSHOP_ORIGIN;
  return origins[0] ?? "http://localhost:3000";
}
