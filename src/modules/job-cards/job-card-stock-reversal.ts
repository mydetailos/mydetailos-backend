/**
 * Returns stock a job card consumed. Mirrors the workshop's multi-unit inventory rules
 * (src/lib/inventory/multi-unit.ts and branch-stock.ts in the workshop app).
 */

type Doc = Record<string, any>;

const PACK_UNIT_RE = /^(box|pack|carton|case)$/i;
const COUNT_UNIT_RE = /^(pcs|pc|piece|pieces|ea|each|unit|units)$/i;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const sameUnit = (a: unknown, b: unknown) => str(a).toLowerCase() === str(b).toLowerCase();
const isLitre = (v: unknown) => ["litre", "liter", "l"].includes(str(v).toLowerCase());

function isMlTracked(part: Doc): boolean {
  return part.stockQuantityMl != null && part.primaryUnit === "Litre" && part.secondaryUnit === "ML";
}

function hasDualUnit(part: Doc): boolean {
  if (isMlTracked(part)) return true;
  const cf = part.conversionFactor;
  if (!Number.isFinite(cf) || cf <= 1) return false;
  const sec = str(part.secondaryUnit);
  const pri = str(part.primaryUnit);
  return Boolean(sec && pri && !sameUnit(sec, pri));
}

function canonicalStock(part: Doc): number {
  if (isMlTracked(part)) return num(part.stockQuantityMl);
  if (part.stockQuantitySecondary != null) return num(part.stockQuantitySecondary);
  if (hasDualUnit(part)) return num(part.quantity) * part.conversionFactor;
  return num(part.quantity);
}

function normalizePart(part: Doc): Doc {
  if (
    part.stockQuantityMl != null &&
    (isLitre(part.primaryUnit) || str(part.secondaryUnit).toLowerCase() === "ml" || !str(part.primaryUnit))
  ) {
    return { ...part, primaryUnit: "Litre", secondaryUnit: "ML", conversionFactor: 1000 };
  }
  const pri = str(part.primaryUnit);
  const sec = str(part.secondaryUnit);
  const cf = part.conversionFactor;
  if (Number.isFinite(cf) && cf > 1 && COUNT_UNIT_RE.test(pri) && PACK_UNIT_RE.test(sec)) {
    const quantity = Math.floor((part.stockQuantitySecondary ?? num(part.quantity)) / cf);
    return {
      ...part,
      primaryUnit: sec.charAt(0).toUpperCase() + sec.slice(1).toLowerCase(),
      secondaryUnit: "PCS",
      stockQuantitySecondary: quantity * cf,
      quantity,
    };
  }
  if (hasDualUnit(part) && !isMlTracked(part) && part.stockQuantitySecondary == null) {
    return { ...part, stockQuantitySecondary: num(part.quantity) * cf };
  }
  return part;
}

function toCanonical(part: Doc, qty: number, unit: unknown): number {
  if (isMlTracked(part)) return isLitre(unit) ? Math.round(qty * 1000) : qty;
  if (hasDualUnit(part) && sameUnit(unit, part.primaryUnit)) return qty * part.conversionFactor;
  return qty;
}

function addStock(part: Doc, amount: number): Doc {
  if (amount <= 0) return part;
  if (isMlTracked(part)) return { ...part, stockQuantityMl: num(part.stockQuantityMl) + amount };
  if (!hasDualUnit(part)) return { ...part, quantity: num(part.quantity) + amount };
  const next = canonicalStock(part) + amount;
  return { ...part, stockQuantitySecondary: next, quantity: Math.floor(next / part.conversionFactor) };
}

function consumedAmount(part: Doc, mov: Doc): number {
  if (typeof mov.stockBeforeSecondary === "number" && typeof mov.stockAfterSecondary === "number") {
    return Math.max(0, mov.stockBeforeSecondary - mov.stockAfterSecondary);
  }
  return Math.max(0, toCanonical(part, Math.abs(num(mov.quantity)), mov.unit));
}

/** OUT movements that have not already been returned (e.g. by an earlier cancellation). */
function outstandingMovements(movements: Doc[]): Doc[] {
  const returned = new Set<string>();
  const outs = movements.filter((m) => m.type === "OUT");
  for (const back of movements.filter((m) => m.type === "IN")) {
    const id = str(back.id);
    const match = outs.find((o) => str(o.id) && id.includes(`-${o.id}-`));
    if (match) returned.add(match.id);
  }
  return outs.filter((o) => !returned.has(o.id));
}

export function reverseJobCardStock(input: {
  jobCardId: string;
  jobNumber: string;
  movements: Doc[];
  parts: Doc[];
  branchStocks: Doc[];
  now: string;
}) {
  const parts = new Map(input.parts.map((p) => [p.id as string, normalizePart(p)]));
  const changedParts = new Set<string>();
  const branchStocks = input.branchStocks.map((s) => ({ ...s }));
  const changedBranchStocks = new Set<string>();
  const reversals: Doc[] = [];

  for (const mov of outstandingMovements(input.movements)) {
    const part = parts.get(mov.partId);
    if (!part) continue;
    const amount = consumedAmount(part, mov);
    if (amount <= 0) continue;

    const before = canonicalStock(part);
    parts.set(part.id, addStock(part, amount));
    changedParts.add(part.id);

    if (mov.branchId && branchStocks.some((s) => s.partId === part.id)) {
      const row = branchStocks.find((s) => s.partId === part.id && s.branchId === mov.branchId);
      if (row) {
        row.quantity = num(row.quantity) + amount;
        row.updatedAt = input.now;
        changedBranchStocks.add(row.id);
      } else {
        const created = {
          id: `bs-${part.id}-${mov.branchId}`,
          partId: part.id,
          branchId: mov.branchId,
          quantity: amount,
          updatedAt: input.now,
        };
        branchStocks.push(created);
        changedBranchStocks.add(created.id);
      }
    }

    reversals.push({
      id: `sm-revert-${input.jobCardId}-${mov.id}-${Date.parse(input.now)}`,
      partId: mov.partId,
      type: "IN",
      quantity: mov.quantity,
      unit: mov.unit,
      reason: `Stock returned — job card ${input.jobNumber} deleted`,
      jobCardId: input.jobCardId,
      performedBy: "system",
      createdAt: input.now,
      movementKind: "JOB_CARD",
      stockBeforeSecondary: before,
      stockAfterSecondary: before + amount,
      ...(mov.branchId ? { branchId: mov.branchId } : {}),
      ...(mov.displayQuantity != null ? { displayQuantity: mov.displayQuantity } : {}),
      ...(mov.displayUnit ? { displayUnit: mov.displayUnit } : {}),
    });
  }

  return {
    parts: [...changedParts].map((id) => parts.get(id)!),
    branchStocks: branchStocks.filter((s) => changedBranchStocks.has(s.id)),
    reversals,
  };
}
