import type { Account, AppState, Category, MsiBudgetMode, Transaction } from './types';
import { addMonths, daysInMonth, monthKeyOf, monthRange, parseDate, toISO } from './format';
import { INTEREST_CATEGORY, INTEREST_CATEGORY_ID, getInterestLedger, interestForMonth } from './interest';
import { DEFAULT_CYCLE, installmentsFor } from './statement';
import { sum } from './utils';

export interface NetWorthPoint {
  date: string;
  value: number;
  assets: number;
  debts: number;
  byAccount: Record<string, number>;
}

export function currentBalances(state: AppState): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const account of state.accounts) balances[account.id] = account.initialBalance;
  for (const tx of state.transactions) {
    if (tx.type === 'transfer') {
      if (balances[tx.accountId] !== undefined) balances[tx.accountId] -= tx.amount;
      if (tx.transferAccountId && balances[tx.transferAccountId] !== undefined) {
        balances[tx.transferAccountId] += tx.amount;
      }
      continue;
    }
    if (balances[tx.accountId] === undefined) continue;
    balances[tx.accountId] += tx.type === 'income' ? tx.amount : -tx.amount;
  }
  // Los intereses de ahorro no son filas de movimiento: se calculan al vuelo.
  const ledger = getInterestLedger(state);
  for (const [accountId, total] of ledger.totals) {
    if (balances[accountId] !== undefined) balances[accountId] += total;
  }
  return balances;
}

export function accountBalance(account: Account, state: AppState) {
  return currentBalances(state)[account.id] ?? 0;
}

export function totalNetWorth(state: AppState) {
  const balances = currentBalances(state);
  return sum(
    state.accounts.filter((a) => !a.archived).map((a) => balances[a.id] ?? 0),
  );
}

export function assetsAndDebts(state: AppState) {
  const balances = currentBalances(state);
  let assets = 0;
  let debts = 0;
  for (const account of state.accounts) {
    if (account.archived) continue;
    const balance = balances[account.id] ?? 0;
    if (balance >= 0) assets += balance;
    else debts += Math.abs(balance);
  }
  return { assets, debts, net: assets - debts };
}

/** Net worth sampled every day across the whole history plus a little runway. */
export function netWorthSeries(state: AppState): NetWorthPoint[] {
  const active = state.accounts.filter((a) => !a.archived);
  const balances: Record<string, number> = {};
  for (const account of active) balances[account.id] = account.initialBalance;

  const sorted = [...state.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const firstDate = sorted.length > 0 ? parseDate(sorted[0].date) : new Date();
  const today = new Date();
  const start = new Date(firstDate);
  start.setDate(start.getDate() - 3);

  const points: NetWorthPoint[] = [];
  let cursor = 0;
  const postings = getInterestLedger(state).postings;
  let postingCursor = 0;

  const snapshot = (date: Date) => {
    const iso = toISO(date);
    while (cursor < sorted.length && sorted[cursor].date <= iso) {
      const tx = sorted[cursor];
      if (tx.type === 'transfer') {
        if (balances[tx.accountId] !== undefined) balances[tx.accountId] -= tx.amount;
        if (tx.transferAccountId && balances[tx.transferAccountId] !== undefined) {
          balances[tx.transferAccountId] += tx.amount;
        }
      } else if (balances[tx.accountId] !== undefined) {
        balances[tx.accountId] += tx.type === 'income' ? tx.amount : -tx.amount;
      }
      cursor += 1;
    }
    while (postingCursor < postings.length && postings[postingCursor].date <= iso) {
      const posting = postings[postingCursor];
      if (balances[posting.accountId] !== undefined) {
        balances[posting.accountId] += posting.amount;
      }
      postingCursor += 1;
    }
    let assets = 0;
    let debts = 0;
    for (const account of active) {
      const value = balances[account.id] ?? 0;
      if (value >= 0) assets += value;
      else debts += Math.abs(value);
    }
    const byAccount: Record<string, number> = {};
    for (const account of active) byAccount[account.id] = balances[account.id] ?? 0;
    points.push({ date: iso, value: assets - debts, assets, debts, byAccount });
  };

  const walk = new Date(start);
  while (walk <= today) {
    snapshot(walk);
    walk.setDate(walk.getDate() + 1);
  }
  return points;
}

export function sliceSeries(points: NetWorthPoint[], days: number | 'all') {
  if (days === 'all' || points.length === 0) return points;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffISO = toISO(cutoff);
  const sliced = points.filter((p) => p.date >= cutoffISO);
  return sliced.length > 1 ? sliced : points.slice(-2);
}

export interface CashflowPoint {
  month: string;
  label: string;
  income: number;
  expense: number;
  net: number;
  savingsRate: number;
}

export function monthTransactions(
  state: AppState,
  key: string,
  msiMode: MsiBudgetMode = state.settings.msiBudgetMode ?? 'purchase',
): Transaction[] {
  const [from, to] = monthRange(key);
  if (msiMode === 'purchase') {
    return state.transactions.filter(
      (tx) => tx.date >= from && tx.date <= to && !tx.excluded,
    );
  }

  const accountMap = new Map(state.accounts.map((acc) => [acc.id, acc]));
  const out: Transaction[] = [];

  for (const tx of state.transactions) {
    if (tx.excluded) continue;
    const isMsi = tx.type === 'expense' && tx.financing && tx.financing.months > 1;
    if (!isMsi) {
      if (tx.date >= from && tx.date <= to) out.push(tx);
      continue;
    }

    const cycle = accountMap.get(tx.accountId)?.cycle ?? DEFAULT_CYCLE;
    for (const slice of installmentsFor(tx, cycle)) {
      if (slice.period.id !== key) continue;
      const ratio = tx.amount > 0 ? slice.amount / tx.amount : 0;
      out.push({
        ...tx,
        date: slice.date >= from && slice.date <= to ? slice.date : slice.period.cutoff,
        amount: slice.amount,
        splits: tx.splits?.map((split) => ({
          ...split,
          amount: Math.round(split.amount * ratio * 100) / 100,
        })),
      });
    }
  }

  return out;
}

function txCategorySlices(tx: Transaction): Array<{ categoryId: string; amount: number }> {
  if (tx.splits && tx.splits.length > 0) {
    return tx.splits.map((s) => ({ categoryId: s.categoryId ?? '__none', amount: s.amount }));
  }
  return [{ categoryId: tx.categoryId ?? '__none', amount: tx.amount }];
}

export function cashflowFor(state: AppState, key: string) {
  const txs = monthTransactions(state, key);
  let income = 0;
  let expense = 0;
  for (const tx of txs) {
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') expense += tx.amount;
  }
  // Los intereses de ahorro cuentan como ingreso del mes en que se abonan.
  income += interestForMonth(state, key);
  const net = income - expense;
  return { income, expense, net, savingsRate: income > 0 ? (net / income) * 100 : 0 };
}

export function cashflowSeries(state: AppState, months: number): CashflowPoint[] {
  const current = monthKeyOf(new Date());
  const out: CashflowPoint[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const key = addMonths(current, -i);
    const flow = cashflowFor(state, key);
    out.push({ month: key, label: key, ...flow });
  }
  return out;
}

export interface CategoryTotal {
  category: Category | null;
  total: number;
  previous: number;
  count: number;
  share: number;
}

export function categoryTotals(
  state: AppState,
  key: string,
  kind: 'expense' | 'income' = 'expense',
): CategoryTotal[] {
  const byId = new Map(state.categories.map((c) => [c.id, c]));
  const current = monthTransactions(state, key).filter((tx) => tx.type === kind);
  const previous = monthTransactions(state, addMonths(key, -1)).filter((tx) => tx.type === kind);

  const totals = new Map<string, { total: number; count: number }>();
  for (const tx of current) {
    for (const part of txCategorySlices(tx)) {
      const entry = totals.get(part.categoryId) ?? { total: 0, count: 0 };
      entry.total += part.amount;
      entry.count += 1;
      totals.set(part.categoryId, entry);
    }
  }
  const prevTotals = new Map<string, number>();
  for (const tx of previous) {
    for (const part of txCategorySlices(tx)) {
      prevTotals.set(part.categoryId, (prevTotals.get(part.categoryId) ?? 0) + part.amount);
    }
  }

  // Intereses de ahorro: ingreso sin fila de movimiento propia.
  if (kind === 'income') {
    const interest = interestForMonth(state, key);
    if (interest > 0) {
      const entry = totals.get(INTEREST_CATEGORY_ID) ?? { total: 0, count: 0 };
      entry.total += interest;
      entry.count += 1;
      totals.set(INTEREST_CATEGORY_ID, entry);
    }
  }

  const grand = sum([...totals.values()].map((v) => v.total));
  return [...totals.entries()]
    .map(([id, entry]) => ({
      category: byId.get(id) ?? (id === INTEREST_CATEGORY_ID ? INTEREST_CATEGORY : null),
      total: entry.total,
      count: entry.count,
      previous: prevTotals.get(id) ?? 0,
      share: grand > 0 ? (entry.total / grand) * 100 : 0,
    }))
    .sort((a, b) => b.total - a.total);
}

export interface BudgetRow {
  category: Category;
  budget: number;
  spent: number;
  remaining: number;
  progress: number;
  pace: number;
  status: 'safe' | 'watch' | 'over';
  cycleSpend: Array<{ day: number; cumulative: number }>;
}

export function budgetRows(state: AppState, key: string): BudgetRow[] {
  const totals = categoryTotals(state, key);
  const map = new Map(totals.map((t) => [t.category?.id, t.total]));
  const now = new Date();
  const isCurrent = key === monthKeyOf(now);
  const total = daysInMonth(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1);
  const elapsed = isCurrent ? now.getDate() : key < monthKeyOf(now) ? total : 0;

  return state.categories
    .filter((c) => c.kind === 'expense' && typeof c.budget === 'number' && c.budget > 0)
    .map((category) => {
      const spent = map.get(category.id) ?? 0;
      const budget = category.budget ?? 0;
      const progress = budget > 0 ? (spent / budget) * 100 : 0;
      const pace = elapsed > 0 ? (spent / budget) / (elapsed / total) : 0;
      const status: BudgetRow['status'] = progress >= 100 ? 'over' : pace > 1.05 ? 'watch' : 'safe';
      return {
        category,
        budget,
        spent,
        remaining: budget - spent,
        progress,
        pace,
        status,
        cycleSpend: cumulativeSpend(state, category.id, key, total),
      };
    })
    .sort((a, b) => b.progress - a.progress);
}

function cumulativeSpend(state: AppState, categoryId: string, key: string, days: number) {
  const txs = monthTransactions(state, key).filter((tx) => tx.type === 'expense');
  const perDay = new Array(days + 1).fill(0);
  for (const tx of txs) {
    const dayNum = Math.min(days, Math.max(1, Number(tx.date.slice(8, 10))));
    for (const part of txCategorySlices(tx)) {
      if (part.categoryId === categoryId) perDay[dayNum] += part.amount;
    }
  }
  const out: Array<{ day: number; cumulative: number }> = [];
  let running = 0;
  for (let d = 1; d <= days; d += 1) {
    running += perDay[d];
    out.push({ day: d, cumulative: running });
  }
  return out;
}

export function merchantTotals(state: AppState, key: string, limit = 6) {
  const txs = monthTransactions(state, key).filter((tx) => tx.type === 'expense');
  const map = new Map<string, { total: number; count: number }>();
  for (const tx of txs) {
    const entry = map.get(tx.merchant) ?? { total: 0, count: 0 };
    entry.total += tx.amount;
    entry.count += 1;
    map.set(tx.merchant, entry);
  }
  return [...map.entries()]
    .map(([merchant, data]) => ({ merchant, ...data }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

export function weekdaySpend(state: AppState, key: string) {
  const txs = monthTransactions(state, key).filter((tx) => tx.type === 'expense');
  const totals = new Array(7).fill(0);
  for (const tx of txs) totals[parseDate(tx.date).getDay()] += tx.amount;
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map((day) => ({ day, total: totals[day] }));
}

export function dailySpendSeries(state: AppState, key: string) {
  const [from] = monthRange(key);
  const days = daysInMonth(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1);
  const txs = monthTransactions(state, key).filter((tx) => tx.type === 'expense');
  const perDay = new Array(days).fill(0);
  for (const tx of txs) perDay[Number(tx.date.slice(8, 10)) - 1] += tx.amount;
  return perDay.map((total, index) => ({ day: index + 1, total }));
}

export function categoryTrend(state: AppState, categoryId: string, months: number) {
  const current = monthKeyOf(new Date());
  const out: Array<{ month: string; total: number }> = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const key = addMonths(current, -i);
    const total = monthTransactions(state, key)
      .filter((tx) => tx.type === 'expense')
      .reduce((acc, tx) => {
        for (const part of txCategorySlices(tx)) {
          if (part.categoryId === categoryId) acc += part.amount;
        }
        return acc;
      }, 0);
    out.push({ month: key, total });
  }
  return out;
}

export function tagTotals(state: AppState, key?: string) {
  const txs = (key ? monthTransactions(state, key) : state.transactions.filter((tx) => !tx.excluded))
    .filter((tx) => tx.type === 'expense' && tx.tags && tx.tags.length > 0);
  const map = new Map<string, { total: number; count: number }>();
  for (const tx of txs) {
    for (const rawTag of tx.tags ?? []) {
      const tag = rawTag.trim();
      if (!tag) continue;
      const entry = map.get(tag) ?? { total: 0, count: 0 };
      entry.total += tx.amount;
      entry.count += 1;
      map.set(tag, entry);
    }
  }
  return [...map.entries()]
    .map(([tag, data]) => ({ tag, total: Math.round(data.total * 100) / 100, count: data.count }))
    .sort((a, b) => b.total - a.total);
}

export function uncategorizedCount(state: AppState) {
  return state.transactions.filter((tx) => tx.type === 'expense' && !tx.categoryId).length;
}

export function monthComparison(state: AppState) {
  const current = monthKeyOf(new Date());
  return { current: cashflowFor(state, current), previous: cashflowFor(state, addMonths(current, -1)) };
}

/** Committed spending: the part of the budget already consumed this month. */
export function budgetHealth(state: AppState) {
  const key = monthKeyOf(new Date());
  const rows = budgetRows(state, key);
  const totalBudget = sum(rows.map((r) => r.budget));
  const totalSpent = sum(rows.map((r) => r.spent));
  const over = rows.filter((r) => r.status === 'over').length;
  return { rows, totalBudget, totalSpent, over };
}

export function searchTransactions(txs: Transaction[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return txs;
  return txs.filter((tx) =>
    `${tx.description} ${tx.merchant} ${tx.notes ?? ''}`.toLowerCase().includes(q),
  );
}
