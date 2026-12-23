/**
 * Read-only: lists workshops whose saved settings still hold the old sample business details.
 * Changes nothing. Usage: npx tsx scripts/list-sample-business-details.ts
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const SAMPLES: Record<string, string> = {
  businessName: "MY DETAIL OS",
  legalEntity: "Samriddhi Agencies",
  businessTagline: "Car Wash & Detailing Studio",
  businessPhone: "+91-80-4123-4567",
  businessWhatsApp: "+91-80-4123-4567",
  businessEmail: "hello@mydetailos.com",
  businessAddress: "80 Feet Road, Koramangala 4th Block, Bengaluru 560034",
  businessWebsite: "www.mydetailos.com",
  gstin: "29AABCT1234F1ZP",
  companyPan: "[Your PAN]",
  bankName: "[Your Bank Name]",
  bankBranch: "[Branch Name]",
  bankAccountNumber: "[Account Number]",
  bankIfsc: "[IFSC Code]",
  bankUpi: "[UPI ID or Number]",
};

const prisma = new PrismaClient();

try {
  const [rows, organizations] = await Promise.all([
    prisma.appJsonRow.findMany({
      where: { collection: "appSettings" },
      select: { organizationId: true, payload: true },
    }),
    prisma.organization.findMany({ select: { id: true, name: true, slug: true } }),
  ]);
  const byId = new Map(organizations.map((o) => [o.id, o]));

  let affected = 0;
  for (const row of rows) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const fields = Object.keys(SAMPLES).filter((key) => payload[key] === SAMPLES[key]);
    if (fields.length === 0) continue;
    affected += 1;
    const org = byId.get(row.organizationId);
    console.log(`${org?.name ?? row.organizationId} (${org?.slug ?? "no slug"}): ${fields.join(", ")}`);
  }

  const saved = new Set(rows.map((r) => r.organizationId));
  console.log(`\n${affected} of ${organizations.length} workshops have sample values saved.`);
  console.log(`${organizations.filter((o) => !saved.has(o.id)).length} have no saved settings.`);
} finally {
  await prisma.$disconnect();
}
