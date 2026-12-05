import type { AppState, Category, InterestFrequency, InterestRule } from './types';
import { parseDate, toISO } from './format';

/**
 * Intereses de cuentas de ahorro.
 *
 * Modelo: devengo diario sobre el saldo real de cada día (así una aportación a
 * mitad de periodo empieza a rentar desde el día siguiente) y capitalización al
 * cerrar cada periodo. La frecuencia solo decide CUÁNDO se abona: con abono
 * mensual el saldo no cambia hasta fin de mes, con abono diario cambia cada día.
 */

export const INTEREST_CATEGORY_ID = 'cat_intereses';

export const INTEREST_CATEGORY: Category = {
  id: INTEREST_CATEGORY_ID,
  name: 'Intereses',
  kind: 'income',
  icon: 'Coins',
  color: '#10b981',
};

export const INTEREST_FREQUENCY_OPTIONS: Array<{
  value: InterestFrequency;
  label: string;
  perYear: number;
}> = [
  { value: 'daily', label: 'Cada día', perYear: 365 },
  { value: 'weekly', label: 'Cada semana', perYear: 52 },
  { value: 'monthly', label: 'Cada mes', perYear: 12 },
  { value: 'quarterly', label: 'Cada trimestre', perYear: 4 },
  { value: 'annual', label: 'Cada año', perYear: 1 },
];

export function periodsPerYear(frequency: InterestFrequency) {
  return INTEREST_FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.perYear ?? 12;
}

export function frequencyLabel(frequency: InterestFrequency) {
  return INTEREST_FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.label ?? 'Cada mes';
}

/** Tipo diario aplicado cada día del periodo. */
export function dailyRate(rule: InterestRule) {
  const rate = rule.annualRate / 100;
  if (rate <= 0) return 0;
  return rule.basis === 'effective' ? Math.pow(1 + rate, 1 / 365) - 1 : rate / 365;
}

/** TAE equivalente dados el tipo y la frecuencia de capitalización. */
export function effectiveAnnualRate(rule: InterestRule) {
  if (rule.basis === 'effective') return rule.annualRate;
  const periods = periodsPerYear(rule.frequency);
  return (Math.pow(1 + rule.annualRate / 100 / periods, periods) - 1) * 100;
}

export function estimateInterest(balance: number, rule: InterestRule) {
  const periods = periodsPerYear(rule.frequency);
  const effective = effectiveAnnualRate(rule);
  const perDay = balance > 0 ? balance * dailyRate(rule) : 0;
  const perPeriod =
    balance > 0 ? balance * (Math.pow(1 + effective / 100, 1 / periods) - 1) : 0;
  return { perDay, perPeriod, effectiveAnnual: effective, periods };
}

function addMonthsClamped(date: Date, months: number) {
  const next = new Date(date);
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, last));
  return next;
}

/** Fecha de cierre del periodo `step` contando desde el alta de la regla. */
function periodBoundary(start: Date, rule: InterestRule, step: number) {
  switch (rule.frequency) {
    case 'daily': {
      const date = new Date(start);
      date.setDate(date.getDate() + step);
      return date;
    }
    case 'weekly': {
      const date = new Date(start);
      date.setDate(date.getDate() + step * 7);
      return date;
    }
    case 'monthly':
      return addMonthsClamped(start, step);
    case 'quarterly':
      return addMonthsClamped(start, step * 3);
    case 'annual':
      return addMonthsClamped(start, step * 12);
    default:
      return addMonthsClamped(start, step);
  }
}

export function nextPostingDate(rule: InterestRule, todayISO: string) {
  const start = parseDate(rule.startDate);
  const today = parseDate(todayISO);
  let step = 1;
  while (step < 40000 && periodBoundary(start, rule, step) <= today) step += 1;
  return toISO(periodBoundary(start, rule, step));
}

export interface InterestPosting {
  accountId: string;
  date: string;
  amount: number;
}

export interface InterestLedger {
  postings: InterestPosting[];
  byAccount: Map<string, InterestPosting[]>;
  totals: Map<string, number>;
}

/** Movimientos diarios que afectan al saldo de una cuenta (transferencias incluidas). */
function movementsFor(state: AppState, accountId: string) {
  const map = new Map<string, number>();
  const add = (date: string, delta: number) => {
    map.set(date, (map.get(date) ?? 0) + delta);
  };
  for (const tx of state.transactions) {
    if (tx.type === 'transfer') {
      if (tx.accountId === accountId) add(tx.date, -tx.amount);
      if (tx.transferAccountId === accountId) add(tx.date, tx.amount);
      continue;
    }
    if (tx.accountId !== accountId) continue;
    add(tx.date, tx.type === 'income' ? tx.amount : -tx.amount);
  }
  return map;
}

function accountPostings(
  state: AppState,
  accountId: string,
  todayISO: string,
): InterestPosting[] {
  const account = state.accounts.find((entry) => entry.id === accountId);
  const rule = account?.interest;
  if (!account || !rule?.enabled || rule.annualRate <= 0) return [];

  const today = parseDate(todayISO);
  const start = parseDate(rule.startDate);
  if (start > today) return [];

  const movements = movementsFor(state, accountId);
  const rate = dailyRate(rule);

  // Saldo al inicio del primer periodo.
  let balance = account.initialBalance;
  for (const [date, delta] of movements) {
    if (date < rule.startDate) balance += delta;
  }

  const postings: InterestPosting[] = [];
  let step = 0;
  let periodStart = start;

  while (step < 40000) {
    const periodEnd = periodBoundary(start, rule, step + 1);
    if (periodEnd > today) break;

    let accrued = 0;
    const cursor = new Date(periodStart);
    while (cursor < periodEnd) {
      const iso = toISO(cursor);
      if (balance > 0) accrued += balance * rate;
      const delta = movements.get(iso);
      if (delta) balance += delta;
      cursor.setDate(cursor.getDate() + 1);
    }

    const amount = Math.round(accrued * 100) / 100;
    if (amount > 0) {
      balance += amount;
      postings.push({ accountId, date: toISO(periodEnd), amount });
    }

    periodStart = periodEnd;
    step += 1;
  }

  return postings;
}

const cache = new WeakMap<AppState, InterestLedger>();

/** Abonos de intereses de todo el estado, con caché por identidad del estado. */
export function getInterestLedger(state: AppState): InterestLedger {
  const cached = cache.get(state);
  if (cached) return cached;

  const todayISO = toISO(new Date());
  const postings: InterestPosting[] = [];
  for (const account of state.accounts) {
    if (account.archived) continue;
    if (!account.interest?.enabled) continue;
    postings.push(...accountPostings(state, account.id, todayISO));
  }
  postings.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const byAccount = new Map<string, InterestPosting[]>();
  const totals = new Map<string, number>();
  for (const posting of postings) {
    const list = byAccount.get(posting.accountId);
    if (list) list.push(posting);
    else byAccount.set(posting.accountId, [posting]);
    totals.set(posting.accountId, (totals.get(posting.accountId) ?? 0) + posting.amount);
  }

  const ledger: InterestLedger = { postings, byAccount, totals };
  cache.set(state, ledger);
  return ledger;
}

export function interestTotalFor(state: AppState, accountId: string) {
  return getInterestLedger(state).totals.get(accountId) ?? 0;
}

export function interestBetween(state: AppState, fromISO: string, toISOValue: string) {
  const ledger = getInterestLedger(state);
  let total = 0;
  for (const posting of ledger.postings) {
    if (posting.date >= fromISO && posting.date <= toISOValue) total += posting.amount;
  }
  return total;
}

/** Intereses abonados dentro de un mes (`yyyy-mm`). */
export function interestForMonth(state: AppState, monthKey: string) {
  const ledger = getInterestLedger(state);
  let total = 0;
  for (const posting of ledger.postings) {
    if (posting.date.slice(0, 7) === monthKey) total += posting.amount;
  }
  return total;
}

export function hasInterestAccounts(state: AppState) {
  return state.accounts.some((account) => account.interest?.enabled && !account.archived);
}
