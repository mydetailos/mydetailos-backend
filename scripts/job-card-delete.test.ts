import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reverseJobCardStock } from "../src/modules/job-cards/job-card-stock-reversal.js";
import { rewardReversal } from "../src/modules/job-cards/job-card-delete.service.js";

const now = "2026-01-01T00:00:00.000Z";
const out = (extra: Record<string, unknown> = {}) => ({
  id: "sm-1",
  partId: "p",
  type: "OUT",
  quantity: 2,
  unit: "PCS",
  jobCardId: "job",
  branchId: "b1",
  stockBeforeSecondary: 100,
  stockAfterSecondary: 98,
  ...extra,
});
const run = (part: Record<string, unknown>, movements = [out()], branchStocks: Record<string, unknown>[] = []) =>
  reverseJobCardStock({ jobCardId: "job", jobNumber: "JC-1", movements, parts: [{ id: "p", ...part }], branchStocks, now });

describe("reverseJobCardStock", () => {
  it("returns ml stock", () => {
    const r = run({ primaryUnit: "Litre", secondaryUnit: "ML", conversionFactor: 1000, quantity: 0, stockQuantityMl: 98 });
    assert.equal(r.parts[0].stockQuantityMl, 100);
  });

  it("returns dual-unit stock", () => {
    const r = run({ primaryUnit: "Box", secondaryUnit: "PCS", conversionFactor: 100, quantity: 0, stockQuantitySecondary: 98 });
    assert.equal(r.parts[0].stockQuantitySecondary, 100);
    assert.equal(r.parts[0].quantity, 1);
  });

  it("returns single-unit and branch stock", () => {
    const r = run({ primaryUnit: "Piece", quantity: 98 }, [out()], [{ id: "bs-p-b1", partId: "p", branchId: "b1", quantity: 8 }]);
    assert.equal(r.parts[0].quantity, 100);
    assert.equal(r.branchStocks[0].quantity, 10);
    assert.equal(r.reversals[0].type, "IN");
  });

  it("converts legacy movements without before/after stock", () => {
    const r = run(
      { primaryUnit: "Box", secondaryUnit: "PCS", conversionFactor: 10, quantity: 1, stockQuantitySecondary: 10 },
      [out({ unit: "Box", quantity: 1, stockBeforeSecondary: undefined, stockAfterSecondary: undefined })]
    );
    assert.equal(r.parts[0].stockQuantitySecondary, 20);
  });

  it("skips stock already returned on cancellation", () => {
    const r = run({ primaryUnit: "Piece", quantity: 100 }, [out(), out({ id: "sm-revert-job-sm-1-123", type: "IN" })]);
    assert.equal(r.parts.length, 0);
  });
});

describe("rewardReversal", () => {
  it("reverses earned and redeemed points on a paid invoice", () => {
    const r = rewardReversal(
      { subtotal: 1000, rewardDiscount: 100, rewardPointsRedeemed: 400, grandTotal: 900, payments: [{ amount: 900 }] },
      1
    );
    assert.deepEqual(r, { pointsDelta: 391 });
  });

  it("ignores unpaid invoices", () => {
    assert.equal(rewardReversal({ subtotal: 1000, grandTotal: 1000, payments: [] }, 1), null);
  });
});
