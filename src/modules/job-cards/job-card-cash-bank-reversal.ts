/**
 * Removes cash and bank receipts that belong to invoices being deleted with a job card.
 * Receipts posted before invoice ids were stored are matched by the payment note.
 */

type Doc = Record<string, any>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const money = (v: number) => Math.round(v * 100) / 100;

export function invoicePaymentNote(invoiceNumber: string): string {
  return `Payment received for ${invoiceNumber}`;
}

function receiptMatchesInvoice(txn: Doc, invoices: Doc[]): boolean {
  if (typeof txn.invoiceId === "string" && invoices.some((inv) => inv.id === txn.invoiceId)) {
    return true;
  }
  const notes = typeof txn.notes === "string" ? txn.notes.trim() : "";
  return invoices.some((inv) => {
    const invoiceNumber = typeof inv.invoiceNumber === "string" ? inv.invoiceNumber : "";
    return Boolean(invoiceNumber) && notes === invoicePaymentNote(invoiceNumber);
  });
}

/** Drop matching receipts, restore account balances, and rebuild running balances. */
export function removeInvoiceReceiptsFromCashBank(input: {
  invoices: Doc[];
  accounts: Doc[];
  transactions: Doc[];
}): { accounts: Doc[]; transactions: Doc[]; removed: Doc[] } {
  const invoices = input.invoices.filter((inv) => inv && typeof inv.id === "string");
  if (!invoices.length) {
    return { accounts: input.accounts, transactions: input.transactions, removed: [] };
  }

  const removed: Doc[] = [];
  const kept: Doc[] = [];
  for (const txn of input.transactions) {
    if (receiptMatchesInvoice(txn, invoices)) removed.push(txn);
    else kept.push(txn);
  }
  if (!removed.length) {
    return { accounts: input.accounts, transactions: input.transactions, removed };
  }

  const deltaByAccount = new Map<string, number>();
  for (const txn of removed) {
    const accountId = typeof txn.accountId === "string" ? txn.accountId : "";
    if (!accountId) continue;
    deltaByAccount.set(accountId, money((deltaByAccount.get(accountId) ?? 0) + num(txn.received) - num(txn.paid)));
  }

  const accounts = input.accounts.map((account) => {
    const delta = deltaByAccount.get(account.id);
    if (!delta) return account;
    return { ...account, balance: money(num(account.balance) - delta) };
  });

  const affected = new Set(deltaByAccount.keys());
  const transactions = kept.map((txn) => ({ ...txn }));
  for (const accountId of affected) {
    const rows = transactions
      .map((txn, index) => ({ txn, index }))
      .filter(({ txn }) => txn.accountId === accountId)
      .sort((a, b) => {
        const byDate = String(a.txn.date ?? "").localeCompare(String(b.txn.date ?? ""));
        return byDate !== 0 ? byDate : b.index - a.index;
      });
    if (!rows.length) continue;
    const account = accounts.find((row) => row.id === accountId);
    const net = rows.reduce((sum, { txn }) => sum + num(txn.received) - num(txn.paid), 0);
    let running = money(num(account?.balance) - net);
    for (const { txn } of rows) {
      running = money(running + num(txn.received) - num(txn.paid));
      txn.balanceAfter = running;
    }
  }

  return { accounts, transactions, removed };
}
