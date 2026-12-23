/**
 * One workshop's business settings, for customer-facing pages and documents.
 * Never falls back to another organization's row.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { SINGLETON_ENTITY_ID, singletonStorageEntityId } from "../constants/json-collections.js";

const PLATFORM_DEFAULT_NAMES = new Set(["my detail os", "mydetailos"]);

/** Saved settings, with the workshop's own name when none has been customized. */
export function withOwnBusinessName(
  settings: unknown,
  organizationName: string | null | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> =
    settings && typeof settings === "object" ? { ...(settings as Record<string, unknown>) } : {};
  const saved = typeof out.businessName === "string" ? out.businessName.trim() : "";
  if (!saved || PLATFORM_DEFAULT_NAMES.has(saved.toLowerCase())) {
    out.businessName = organizationName?.trim() || saved;
  }
  return out;
}

export async function loadOrgBusinessSettings(
  organizationId: string,
  db: Prisma.TransactionClient = prisma
): Promise<Record<string, unknown>> {
  const scopedId = singletonStorageEntityId(organizationId);
  const [rows, organization] = await Promise.all([
    db.appJsonRow.findMany({
      where: {
        collection: "appSettings",
        organizationId,
        entityId: { in: [scopedId, SINGLETON_ENTITY_ID] },
      },
      select: { entityId: true, payload: true },
    }),
    db.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
  ]);
  const row = rows.find((r) => r.entityId === scopedId) ?? rows[0];
  return withOwnBusinessName(row?.payload, organization?.name);
}
