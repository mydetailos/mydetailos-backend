import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { SINGLETON_ENTITY_ID, singletonStorageEntityId } from "../../constants/json-collections.js";
import { reverseJobCardStock } from "./job-card-stock-reversal.js";
import { removeInvoiceReceiptsFromCashBank } from "./job-card-cash-bank-reversal.js";

type Doc = Record<string, any>;
type Row = { entityId: string; payload: Doc };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const json = (v: Doc) => v as Prisma.InputJsonObject;

/** Customer reward adjustment for removing an invoice; only fully paid invoices earned rewards. */
export function rewardReversal(invoice: Doc, pointsPer100: number) {
  const payments: Doc[] = Array.isArray(invoice.payments) ? invoice.payments : [];
  const paid = payments.reduce((sum, p) => sum + num(p?.amount), 0) + num(invoice.walletAmountUsed);
  if (paid < num(invoice.grandTotal) - 0.01) return null;
  const redeemed =
    num(invoice.rewardPointsRedeemed) > 0
      ? Math.floor(invoice.rewardPointsRedeemed)
      : Math.max(0, Math.floor(num(invoice.rewardDiscount)));
  const taxable = Math.max(
    0,
    num(invoice.subtotal) - num(invoice.discountAmount) - num(invoice.rewardDiscount) - num(invoice.referralDiscount)
  );
  const earned = taxable > 0 ? Math.floor((taxable / 100) * pointsPer100) : 0;
  return { pointsDelta: redeemed - earned };
}

/**
 * Deletes a job card with its invoices, cash-bank receipts and audit trail, and returns the stock it used.
 */
export async function deleteJobCardCascade(organizationId: string, jobCardId: string): Promise<boolean> {
  return prisma.$transaction(
    async (tx) => {
      // Share the snapshot locks so a concurrent inventory or cash-bank write can't interleave.
      for (const collection of ["branchStocks", "parts", "stockMovements", "cashBank"]) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`appJsonRow:${organizationId}:${collection}`}))`;
      }

      const [job] = await tx.$queryRaw<Row[]>`
        SELECT "entityId", payload FROM "AppJsonRow"
        WHERE collection = 'jobCards' AND "entityId" = ${jobCardId} AND "organizationId" = ${organizationId}
        FOR UPDATE`;
      if (!job) return false;

      const now = new Date().toISOString();
      const jobNumber = typeof job.payload.jobNumber === "string" ? job.payload.jobNumber : jobCardId;

      const invoices = await tx.$queryRaw<Row[]>`
        SELECT "entityId", payload - 'storedPdf' AS payload FROM "AppJsonRow"
        WHERE collection = 'invoices' AND "organizationId" = ${organizationId}
          AND payload->>'jobCardId' = ${jobCardId}
        FOR UPDATE`;
      const invoiceIds = invoices.map((r) => r.entityId);

      const movements = await tx.$queryRaw<Row[]>`
        SELECT "entityId", payload FROM "AppJsonRow"
        WHERE collection = 'stockMovements' AND "organizationId" = ${organizationId}
          AND (payload->>'jobCardId' = ${jobCardId}
            ${invoiceIds.length ? Prisma.sql`OR payload->>'invoiceId' IN (${Prisma.join(invoiceIds)})` : Prisma.empty})`;

      const partIds = [...new Set(movements.map((m) => m.payload.partId).filter((id) => typeof id === "string"))];
      if (partIds.length) {
        const parts = await tx.$queryRaw<Row[]>`
          SELECT "entityId", payload FROM "AppJsonRow"
          WHERE collection = 'parts' AND "organizationId" = ${organizationId}
            AND "entityId" IN (${Prisma.join(partIds)})
          FOR UPDATE`;
        const branchStocks = await tx.$queryRaw<Row[]>`
          SELECT "entityId", payload FROM "AppJsonRow"
          WHERE collection = 'branchStocks' AND "organizationId" = ${organizationId}
            AND payload->>'partId' IN (${Prisma.join(partIds)})
          FOR UPDATE`;
        const withId = (r: Row) => ({ ...r.payload, id: r.entityId });
        const result = reverseJobCardStock({
          jobCardId,
          jobNumber,
          movements: movements.map(withId),
          parts: parts.map(withId),
          branchStocks: branchStocks.map(withId),
          now,
        });
        const save = (collection: string, doc: Doc) =>
          tx.appJsonRow.upsert({
            where: { collection_entityId: { collection, entityId: doc.id } },
            create: { collection, entityId: doc.id, organizationId, payload: json(doc) },
            update: { payload: json(doc) },
          });
        for (const part of result.parts) await save("parts", part);
        for (const stock of result.branchStocks) await save("branchStocks", stock);
        for (const mov of result.reversals) {
          await tx.appJsonRow.create({
            data: { collection: "stockMovements", entityId: mov.id, organizationId, payload: json(mov) },
          });
        }
      }

      if (invoices.length) {
        const rewardRows = await tx.appJsonRow.findMany({
          where: {
            collection: "customerRewardSettings",
            organizationId,
            entityId: { in: [singletonStorageEntityId(organizationId), SINGLETON_ENTITY_ID] },
          },
          select: { entityId: true, payload: true },
        });
        const rewardCfg = (rewardRows.find((r) => r.entityId !== SINGLETON_ENTITY_ID) ?? rewardRows[0])?.payload as
          | Doc
          | undefined;
        const configured = Number(rewardCfg?.pointsPer100);
        const pointsPer100 = Number.isFinite(configured) && configured > 0 ? configured : 1;

        for (const { entityId, payload: invoice } of invoices) {
          const customerId = typeof invoice.customerId === "string" ? invoice.customerId : "";
          if (!customerId) continue;
          const customer = await tx.customer.findFirst({ where: { id: customerId, organizationId } });
          if (!customer) continue;

          const walletUsed = num(invoice.walletAmountUsed);
          const reward = rewardReversal(invoice, pointsPer100);
          if (walletUsed <= 0 && !reward) continue;

          const walletBalance =
            walletUsed > 0 ? Math.round((customer.walletBalance + walletUsed) * 100) / 100 : customer.walletBalance;
          await tx.customer.update({
            where: { id: customerId },
            data: {
              walletBalance,
              ...(reward
                ? {
                    rewardPoints: Math.max(0, customer.rewardPoints + reward.pointsDelta),
                    totalVisits: Math.max(0, customer.totalVisits - 1),
                  }
                : {}),
            },
          });
          if (walletUsed > 0) {
            const txId = `wtx-${randomUUID()}`;
            await tx.appJsonRow.create({
              data: {
                collection: "walletTransactions",
                entityId: txId,
                organizationId,
                payload: {
                  id: txId,
                  customerId,
                  customerName: customer.name,
                  type: "CREDIT",
                  amount: walletUsed,
                  source: "REFUND",
                  referenceId: invoice.invoiceNumber || entityId,
                  description: `Wallet refund — job card ${jobNumber} deleted`,
                  balanceAfter: walletBalance,
                  createdAt: now,
                },
              },
            });
          }
        }

        await tx.appJsonRow.deleteMany({
          where: { collection: "invoices", organizationId, entityId: { in: invoiceIds } },
        });

        const cashBankRows = await tx.appJsonRow.findMany({
          where: {
            collection: "cashBank",
            organizationId,
            entityId: { in: [singletonStorageEntityId(organizationId), SINGLETON_ENTITY_ID] },
          },
        });
        const cashBankRow =
          cashBankRows.find((row) => row.entityId !== SINGLETON_ENTITY_ID) ?? cashBankRows[0];
        const cashBank = cashBankRow?.payload && typeof cashBankRow.payload === "object"
          ? (cashBankRow.payload as Doc)
          : null;
        if (cashBankRow && cashBank) {
          const cleaned = removeInvoiceReceiptsFromCashBank({
            invoices: invoices.map(({ entityId, payload }) => ({ ...payload, id: entityId })),
            accounts: Array.isArray(cashBank.accounts) ? cashBank.accounts : [],
            transactions: Array.isArray(cashBank.transactions) ? cashBank.transactions : [],
          });
          if (cleaned.removed.length) {
            await tx.appJsonRow.update({
              where: { collection_entityId: { collection: "cashBank", entityId: cashBankRow.entityId } },
              data: {
                payload: json({
                  ...cashBank,
                  accounts: cleaned.accounts,
                  transactions: cleaned.transactions,
                }),
              },
            });
          }
        }
      }

      await tx.$executeRaw`
        DELETE FROM "AppJsonRow"
        WHERE collection = 'activityLogs' AND "organizationId" = ${organizationId}
          AND payload->>'entityId' IN (${Prisma.join([jobCardId, ...invoiceIds])})`;

      await tx.appJsonRow.delete({
        where: { collection_entityId: { collection: "jobCards", entityId: jobCardId } },
      });
      return true;
    },
    { timeout: 30_000 }
  );
}
