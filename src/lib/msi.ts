import type { Account, AppState, Category, Transaction } from './types';
import {
  DEFAULT_CYCLE,
  buildStatements,
  installmentsFor,
  type CardPeriod,
  type Statement,
} from './statement';
import { addMonths, toISO } from './format';

export type MsiSliceStatus = 'paid' | 'billed' | 'open' | 'future';

export interface MsiSlice {
  period: CardPeriod;
  amount: number;
  index: number;
  total: number;
  date: string;
  status: MsiSliceStatus;
}

export type MsiPurchaseStatus = 'active' | 'pending_payment' | 'completed';

export interface MsiPurchase {
  tx: Transaction;
  account: Account | null;
  category: Category | null;
  months: number;
  monthlyAmount: number;
  slices: MsiSlice[];
  paidCount: number;
  billedCount: number;
  closedCount: number;
  futureCount: number;
  openSlice: MsiSlice | null;
  nextSlice: MsiSlice | null;
  paidAmount: number;
  billedAmount: number;
  openAmount: number;
  futureAmount: number;
  /** Todo lo que falta por liquidar (por pagar + en curso + futuras). */
  remainingAmount: number;
  progressPct: number;
  status: MsiPurchaseStatus;
  firstCutoff: string;
  lastCutoff: string;
  lastDue: string;
}

export interface MsiCardBreakdown {
  account: Account;
  activeCount: number;
  completedCount: number;
  monthlyCurrent: number;
  pendingTotal: number;
  futureTotal: number;
  limitSharePct: number | null;
}

export interface MsiProjectionMonth {
  month: string;
  total: number;
  simulated?: number;
  count: number;
  items: Array<{
    txId: string;
    description: string;
    merchant: string;
    accountName: string;
    accountColor: string;
    index: number;
    total: number;
    amount: number;
    status: MsiSliceStatus;
    dueDate: string;
  }>;
}

export interface MsiSimulationResult {
  monthlyInstallment: number;
  firstDueDate: string;
  lastDueDate: string;
  currentMonthTotal: number;
  nextMonthTotal: number;
  newCardPending: number;
  newLimitSharePct: number | null;
  projection: MsiProjectionMonth[];
}

export interface MsiOverview {
  purchases: MsiPurchase[];
  activePurchases: MsiPurchase[];
  completedPurchases: MsiPurchase[];
  totalOriginal: number;
  totalPaid: number;
  totalRemaining: number;
  totalFuture: number;
  currentMonthlyTotal: number;
  nextMonthTotal: number;
  lastDueDate: string | null;
  nextEndingPurchase: MsiPurchase | null;
  cardBreakdowns: MsiCardBreakdown[];
  projection: MsiProjectionMonth[];
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function resolveSliceStatus(
  period: CardPeriod,
  statement: Statement | undefined,
  today: string,
  settledManually: boolean,
): MsiSliceStatus {
  if (settledManually) return 'paid';
  if (statement) {
    if (statement.status === 'closed') return statement.settled ? 'paid' : 'billed';
    if (statement.charges > 0 && statement.settled) return 'paid';
    if (statement.status === 'open') return 'open';
    return 'future';
  }
  if (period.cutoff <= today) return 'billed';
  if (period.start <= today) return 'open';
  return 'future';
}

export function buildMsiOverview(state: AppState, today = toISO(new Date())): MsiOverview {
  const accountMap = new Map(state.accounts.map((account) => [account.id, account]));
  const categoryMap = new Map(state.categories.map((category) => [category.id, category]));
  const statementsByAccount = new Map<string, Map<string, Statement>>();

  const getStatementsMap = (accountId: string) => {
    const cached = statementsByAccount.get(accountId);
    if (cached) return cached;
    const account = accountMap.get(accountId);
    const cycle = account?.cycle ?? DEFAULT_CYCLE;
    const list = buildStatements(state.transactions, accountId, cycle, today);
    const map = new Map(list.map((statement) => [statement.period.id, statement]));
    statementsByAccount.set(accountId, map);
    return map;
  };

  const msiTxs = state.transactions
    .filter((tx) => tx.type === 'expense' && tx.financing && tx.financing.months > 1)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const purchases: MsiPurchase[] = msiTxs.map((tx) => {
    const account = accountMap.get(tx.accountId) ?? null;
    const category = tx.categoryId ? categoryMap.get(tx.categoryId) ?? null : null;
    const cycle = account?.cycle ?? DEFAULT_CYCLE;
    const stMap = getStatementsMap(tx.accountId);

    const rawSlices = installmentsFor(tx, cycle);
    const settledMonths = tx.financing?.settledEarlyAt
      ? rawSlices.length
      : Math.max(0, Math.round(tx.financing?.settledMonths ?? 0));
    const slices: MsiSlice[] = rawSlices.map((slice) => ({
      ...slice,
      status: resolveSliceStatus(
        slice.period,
        stMap.get(slice.period.id),
        today,
        slice.index <= settledMonths,
      ),
    }));

    const months = slices.length;
    let paidCount = 0;
    let billedCount = 0;
    let futureCount = 0;
    let paidAmount = 0;
    let billedAmount = 0;
    let openAmount = 0;
    let futureAmount = 0;
    let openSlice: MsiSlice | null = null;
    let nextSlice: MsiSlice | null = null;

    for (const slice of slices) {
      if (slice.status === 'paid') {
        paidCount += 1;
        paidAmount += slice.amount;
      } else {
        if (!nextSlice) nextSlice = slice;
        if (slice.status === 'billed') {
          billedCount += 1;
          billedAmount += slice.amount;
        } else if (slice.status === 'open') {
          openSlice = slice;
          openAmount += slice.amount;
        } else {
          futureCount += 1;
          futureAmount += slice.amount;
        }
      }
    }

    paidAmount = round2(paidAmount);
    billedAmount = round2(billedAmount);
    openAmount = round2(openAmount);
    futureAmount = round2(futureAmount);
    const remainingAmount = round2(Math.max(0, tx.amount - paidAmount));
    const closedCount = paidCount + billedCount;

    const status: MsiPurchaseStatus =
      paidCount === months
        ? 'completed'
        : !openSlice && futureCount === 0 && billedCount > 0
          ? 'pending_payment'
          : 'active';

    const progressPct = months > 0 ? Math.min(100, (paidCount / months) * 100) : 0;

    return {
      tx,
      account,
      category,
      months,
      monthlyAmount: slices[0]?.amount ?? round2(tx.amount / Math.max(1, months)),
      slices,
      paidCount,
      billedCount,
      closedCount,
      futureCount,
      openSlice,
      nextSlice,
      paidAmount,
      billedAmount,
      openAmount,
      futureAmount,
      remainingAmount,
      progressPct,
      status,
      firstCutoff: slices[0]?.period.cutoff ?? tx.date,
      lastCutoff: slices[slices.length - 1]?.period.cutoff ?? tx.date,
      lastDue: slices[slices.length - 1]?.period.due ?? tx.date,
    };
  });

  const activePurchases = purchases.filter((p) => p.status !== 'completed');
  const completedPurchases = purchases.filter((p) => p.status === 'completed');

  const totalOriginal = round2(activePurchases.reduce((acc, p) => acc + p.tx.amount, 0));
  const totalPaid = round2(activePurchases.reduce((acc, p) => acc + p.paidAmount, 0));
  const totalRemaining = round2(activePurchases.reduce((acc, p) => acc + p.remainingAmount, 0));
  const totalFuture = round2(activePurchases.reduce((acc, p) => acc + p.futureAmount, 0));

  // Proyección mensual por mes de vencimiento de las cuotas pendientes (excluyendo ya pagadas)
  const currentMonth = today.slice(0, 7);
  const nextMonth = addMonths(currentMonth, 1);
  const projectionMap = new Map<string, MsiProjectionMonth>();

  for (const purchase of activePurchases) {
    for (const slice of purchase.slices) {
      if (slice.status === 'paid') continue;
      const dueMonth = slice.period.due.slice(0, 7);
      const existing = projectionMap.get(dueMonth) ?? {
        month: dueMonth,
        total: 0,
        count: 0,
        items: [],
      };
      existing.total = round2(existing.total + slice.amount);
      existing.count += 1;
      existing.items.push({
        txId: purchase.tx.id,
        description: purchase.tx.description,
        merchant: purchase.tx.merchant,
        accountName: purchase.account?.name ?? 'Tarjeta',
        accountColor: purchase.account?.color ?? '#8272ff',
        index: slice.index,
        total: slice.total,
        amount: slice.amount,
        status: slice.status,
        dueDate: slice.period.due,
      });
      projectionMap.set(dueMonth, existing);
    }
  }

  // Construir serie continua desde el primer mes pendiente hasta el último (máx. 24 meses)
  const sortedMonths = [...projectionMap.keys()].sort();
  const projection: MsiProjectionMonth[] = [];
  if (sortedMonths.length > 0) {
    const startMonth = sortedMonths[0] < currentMonth ? sortedMonths[0] : currentMonth;
    const endMonth = sortedMonths[sortedMonths.length - 1];
    let cursor = startMonth;
    for (let guard = 0; guard < 36; guard += 1) {
      projection.push(
        projectionMap.get(cursor) ?? {
          month: cursor,
          total: 0,
          count: 0,
          items: [],
        },
      );
      if (cursor >= endMonth) break;
      cursor = addMonths(cursor, 1);
    }
  }

  const currentMonthlyTotal = round2(
    activePurchases.reduce(
      (acc, p) => acc + (p.openSlice ? p.openSlice.amount : p.billedAmount),
      0,
    ),
  );
  const nextMonthTotal = projectionMap.get(nextMonth)?.total ?? 0;

  const lastDueDate = activePurchases.reduce<string | null>((latest, p) => {
    if (!latest || p.lastDue > latest) return p.lastDue;
    return latest;
  }, null);

  const nextEndingPurchase =
    activePurchases
      .slice()
      .sort((a, b) => (a.lastDue < b.lastDue ? -1 : a.lastDue > b.lastDue ? 1 : 0))[0] ?? null;

  // Desglose por tarjeta de crédito
  const cardAccounts = state.accounts.filter(
    (account) => !account.archived && account.type === 'credit_card',
  );
  const cardBreakdowns: MsiCardBreakdown[] = cardAccounts
    .map((account) => {
      const forCard = purchases.filter((p) => p.tx.accountId === account.id);
      const activeForCard = forCard.filter((p) => p.status !== 'completed');
      const completedForCard = forCard.filter((p) => p.status === 'completed');
      const monthlyCurrent = round2(
        activeForCard.reduce(
          (acc, p) => acc + (p.openSlice ? p.openSlice.amount : p.billedAmount),
          0,
        ),
      );
      const pendingTotal = round2(activeForCard.reduce((acc, p) => acc + p.remainingAmount, 0));
      const futureTotal = round2(activeForCard.reduce((acc, p) => acc + p.futureAmount, 0));
      const limitSharePct =
        account.creditLimit && account.creditLimit > 0
          ? Math.min(100, (pendingTotal / account.creditLimit) * 100)
          : null;
      return {
        account,
        activeCount: activeForCard.length,
        completedCount: completedForCard.length,
        monthlyCurrent,
        pendingTotal,
        futureTotal,
        limitSharePct,
      };
    })
    .filter((row) => row.activeCount > 0 || row.completedCount > 0);

  return {
    purchases,
    activePurchases,
    completedPurchases,
    totalOriginal,
    totalPaid,
    totalRemaining,
    totalFuture,
    currentMonthlyTotal,
    nextMonthTotal,
    lastDueDate,
    nextEndingPurchase,
    cardBreakdowns,
    projection,
  };
}

export function simulateMsiAddition(
  overview: MsiOverview,
  params: {
    amount: number;
    months: number;
    account: Account | null;
    today?: string;
  },
): MsiSimulationResult | null {
  const today = params.today ?? toISO(new Date());
  const amount = Math.max(0, params.amount);
  const months = Math.max(2, Math.round(params.months));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const cycle = params.account?.cycle ?? DEFAULT_CYCLE;
  const syntheticTx: Transaction = {
    id: '__sim',
    accountId: params.account?.id ?? '__sim',
    date: today,
    description: 'Compra simulada',
    merchant: 'Simulación',
    amount,
    type: 'expense',
    categoryId: null,
    excluded: false,
    source: 'manual',
    createdAt: today,
    financing: { months },
  };

  const slices = installmentsFor(syntheticTx, cycle);
  const simByMonth = new Map<string, number>();
  for (const slice of slices) {
    const dueMonth = slice.period.due.slice(0, 7);
    simByMonth.set(dueMonth, round2((simByMonth.get(dueMonth) ?? 0) + slice.amount));
  }

  const baseMap = new Map(overview.projection.map((m) => [m.month, m]));
  const allMonths = new Set([...baseMap.keys(), ...simByMonth.keys()]);
  const sorted = [...allMonths].sort();
  const currentMonth = today.slice(0, 7);
  const nextMonth = addMonths(currentMonth, 1);

  const combined: MsiProjectionMonth[] = [];
  if (sorted.length > 0) {
    const startMonth = sorted[0] < currentMonth ? sorted[0] : currentMonth;
    const endMonth = sorted[sorted.length - 1];
    let cursor = startMonth;
    for (let guard = 0; guard < 36; guard += 1) {
      const existing = baseMap.get(cursor);
      const simulated = simByMonth.get(cursor) ?? 0;
      combined.push(
        existing
          ? { ...existing, simulated }
          : { month: cursor, total: 0, simulated, count: 0, items: [] },
      );
      if (cursor >= endMonth) break;
      cursor = addMonths(cursor, 1);
    }
  }

  const firstDueMonth = slices[0]?.period.due.slice(0, 7) ?? currentMonth;
  const cardRow = params.account
    ? overview.cardBreakdowns.find((c) => c.account.id === params.account?.id)
    : undefined;
  const newCardPending = round2((cardRow?.pendingTotal ?? 0) + amount);
  const limit = params.account?.creditLimit;
  const newLimitSharePct =
    limit && limit > 0 ? Math.min(100, (newCardPending / limit) * 100) : null;

  return {
    monthlyInstallment: slices[0]?.amount ?? round2(amount / months),
    firstDueDate: slices[0]?.period.due ?? today,
    lastDueDate: slices[slices.length - 1]?.period.due ?? today,
    currentMonthTotal: round2(
      overview.currentMonthlyTotal +
        (firstDueMonth === currentMonth ? slices[0]?.amount ?? 0 : 0),
    ),
    nextMonthTotal: round2(overview.nextMonthTotal + (simByMonth.get(nextMonth) ?? 0)),
    newCardPending,
    newLimitSharePct,
    projection: combined,
  };
}
