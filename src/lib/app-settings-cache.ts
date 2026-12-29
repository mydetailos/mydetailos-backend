import type { BrandingPayload } from "./data-scope.js";
import { SimpleCache } from "./simple-cache.js";

/** Per-org caches derived from appSettings. Cleared whenever appSettings is written. */
export const brandingCache = new SimpleCache<BrandingPayload>(60_000);
export const gstStatusCache = new SimpleCache<"REGISTERED" | "NOT_REGISTERED">(60_000);

export function invalidateAppSettingsCaches(organizationId: string): void {
  brandingCache.invalidate(organizationId);
  brandingCache.invalidate("__global__");
  gstStatusCache.invalidate(organizationId);
}
