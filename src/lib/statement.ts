import type { Account, AppState, CardCycle, Transaction } from './types';
import { daysInMonth, parseDate, toISO } from './format';

/**
 * Estados de cuenta de tarjeta.
 *
 * Un periodo abarca desde el día siguiente al corte anterior hasta el corte
 * actual (inclusive). Los cargos se derivan de los movimientos: nada se guarda,
 * así que corregir un gasto recoloca los periodos automáticamente.
 */

export const DEFAULT_CYCLE: CardCycle = { cutoffDay: 25, dueDay: 5 };

export const FINANCING_OPTIONS = [3, 6, 9, 12, 18, 24];

function clampDay(day: number, year: number, monthIndex: number) {
  const last = daysInMonth(year, monthIndex);
  return Math.min(Math.max(Math.round(day), 1), last);
}

function dateAt(year: number, monthIndex: number, day: number) {
  return new Date(year, monthIndex, clampDay(day, year, monthIndex));
}

export interface CardPeriod {
  /** yyyy-mm del día de corte. */
  id: string;
  cutoff: string;
  /** Día siguiente al corte anterior. */
  start: string;
  due: string;
}

export function periodAt(cycle: CardCycle, year: number, monthIndex: number): CardPeriod {
  const cutoffDate = dateAt(year, monthIndex, cycle.cutoffDay);
  const previousCutoff = dateAt(year, monthIndex - 1, cycle.cutoffDay);
  const startDate = new Date(previousCutoff);
  startDate.setDate(startDate.getDate() + 1);

  let dueDate = dateAt(year, monthIndex, cycle.dueDay);
  if (dueDate <= cutoffDate) dueDate = dateAt(year, monthIndex + 1, cycle.dueDay);

  return {
    id: toISO(cutoffDate).slice(0, 7),
    cutoff: toISO(cutoffDate),
    start: toISO(startDate),
    due: toISO(dueDate),
  };
}

export function shiftPeriod(cycle: CardCycle, period: CardPeriod, delta: number): CardPeriod {
  const [year, month] = period.id.split('-').map(Number);
  return periodAt(cycle, year, month - 1 + delta);
}

/** Periodo al que va un movimiento: el primer corte en esa fecha o después. */
export function periodForDate(cycle: CardCycle, iso: string): CardPeriod {
  const date = parseDate(iso);
  const thisMonthCutoff = dateAt(date.getFullYear(), date.getMonth(), cycle.cutoffDay);
  if (date <= thisMonthCutoff) {
    return periodAt(cycle, date.getFullYear(), date.getMonth());
  }
  return periodAt(cycle, date.getFullYear(), date.getMonth() + 1);
}

export interface StatementItem {
  key: string;
  description: string;
  amount: number;
  date: string;
  kind: 'charge' | 'refund' | 'payment';
  transactionId?: string;
  installment?: { index: number; total: number };
}

export type StatementStatus = 'closed' | 'open' | 'future';

export interface Statement {
  period: CardPeriod;
  /** closed = ya se emitió; open = en curso; future = cuotas programadas. */
  status: StatementStatus;
  /** Cargos del periodo (compras, cuotas y devoluciones). */
  charges: number;
  /** Parte de los cargos ya cubierta por pagos. */
  paid: number;
  /** Pendiente al corte: charges − paid. */
  pending: number;
  settled: boolean;
  items: StatementItem[];
}

interface MoneyEvent {
  date: string;
  kind: 'charge' | 'payment';
  amount: number;
  periodId: string;
  item: StatementItem;
}

/** Cuotas de una compra financiada, una por periodo desde el de la compra. */
export function installmentsFor(tx: Transaction, cycle: CardCycle) {
  const months = Math.max(1, Math.round(tx.financing?.months ?? 1));
  const base = periodForDate(cycle, tx.date);
  if (months <= 1) {
    return [{ period: base, amount: tx.amount, index: 1, total: 1, date: tx.date }];
  }
  const rounded = Math.floor((tx.amount * 100) / months) / 100;
  const out: Array<{ period: CardPeriod; amount: number; index: number; total: number; date: string }> = [];
  let accumulated = 0;
  for (let index = 1; index <= months; index += 1) {
    const period = shiftPeriod(cycle, base, index - 1);
    const amount =
      index === months
        ? Math.round((tx.amount - accumulated) * 100) / 100
        : rounded;
    accumulated = Math.round((accumulated + amount) * 100) / 100;
    out.push({
      period,
      amount,
      index,
      total: months,
      date: index === 1 ? tx.date : period.cutoff,
    });
  }

  const settledEarlyAt = tx.financing?.settledEarlyAt;
  if (!settledEarlyAt) return out;

  // Si hubo liquidación anticipada, las cuotas posteriores a esa fecha se
  // consolidan en un único cargo en el periodo de liquidación para cuadrar el saldo.
  const settledPeriod = periodForDate(cycle, settledEarlyAt);
  const kept = out.filter((slice) => slice.period.cutoff <= settledEarlyAt);
  const remaining = out.filter((slice) => slice.period.cutoff > settledEarlyAt);
  if (remaining.length === 0) return out;

  const remainingAmount = Math.round(remaining.reduce((sum, slice) => sum + slice.amount, 0) * 100) / 100;
  return [
    ...kept,
    {
      period: settledPeriod,
      amount: remainingAmount,
      index: kept.length + 1,
      total: kept.length + 1,
      date: settledEarlyAt,
    },
  ];
}

function eventsFor(
  transactions: Transaction[],
  accountId: string,
  cycle: CardCycle,
): MoneyEvent[] {
  const events: MoneyEvent[] = [];

  for (const tx of transactions) {
    const isIncomingPayment = tx.type === 'transfer' && tx.transferAccountId === accountId;
    if (isIncomingPayment) {
      events.push({
        date: tx.date,
        kind: 'payment',
        amount: tx.amount,
        periodId: periodForDate(cycle, tx.date).id,
        item: {
          key: `${tx.id}:pay`,
          description: tx.description,
          amount: tx.amount,
          date: tx.date,
          kind: 'payment',
          transactionId: tx.id,
        },
      });
      continue;
    }
    if (tx.accountId !== accountId) continue;

    if (tx.type === 'expense') {
      for (const slice of installmentsFor(tx, cycle)) {
        events.push({
          date: slice.date,
          kind: 'charge',
          amount: slice.amount,
          periodId: slice.period.id,
          item: {
            key: `${tx.id}:${slice.index}`,
            description: tx.description,
            amount: slice.amount,
            date: slice.date,
            kind: 'charge',
            transactionId: tx.id,
            installment: slice.total > 1 ? { index: slice.index, total: slice.total } : undefined,
          },
        });
      }
      continue;
    }

    // Devolución a la tarjeta o disposición de efectivo.
    events.push({
      date: tx.date,
      kind: 'charge',
      amount: tx.type === 'income' ? -tx.amount : tx.amount,
      periodId: periodForDate(cycle, tx.date).id,
      item: {
        key: tx.id,
        description: tx.description,
        amount: tx.type === 'income' ? -tx.amount : tx.amount,
        date: tx.date,
        kind: tx.type === 'income' ? 'refund' : 'charge',
        transactionId: tx.id,
      },
    });
  }

  return events;
}

/**
 * Construye los estados de cuenta desde el primer movimiento de la tarjeta
 * hasta `today`. Los pagos se imputan al periodo pendiente más antiguo.
 */
export function buildStatements(
  transactions: Transaction[],
  accountId: string,
  cycle: CardCycle,
  today = toISO(new Date()),
  initialBalance = 0,
): Statement[] {
  const events = eventsFor(
    transactions.filter((tx) => tx.date <= today),
    accountId,
    cycle,
  );
  if (events.length === 0) return [];

  const periodIds = new Set(events.map((event) => event.periodId));
  const sortedIds = [...periodIds].sort();

  // Rango continuo de periodos entre el primero y el último tocado o hoy.
  const firstId = sortedIds[0];
  const todayPeriodId = periodForDate(cycle, today).id;
  const lastId = todayPeriodId > sortedIds[sortedIds.length - 1] ? todayPeriodId : sortedIds[sortedIds.length - 1];

  const periods: CardPeriod[] = [];
  const [firstYear, firstMonth] = firstId.split('-').map(Number);
  let cursor = periodAt(cycle, firstYear, firstMonth - 1);
  for (let guard = 0; guard < 600; guard += 1) {
    if (cursor.id > lastId) break;
    periods.push(cursor);
    cursor = shiftPeriod(cycle, cursor, 1);
  }

  const pending = new Map<string, number>();
  const allocated = new Map<string, number>();
  let openingDebt = initialBalance < 0 ? Math.abs(initialBalance) : 0;
  let credit = 0;

  const ordered = [...events].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.kind === b.kind ? 0 : a.kind === 'charge' ? -1 : 1;
  });

  for (const event of ordered) {
    if (event.kind === 'charge') {
      let amount = event.amount;
      // El saldo a favor se descuenta del siguiente cargo.
      if (credit > 0 && amount > 0) {
        const used = Math.min(credit, amount);
        credit -= used;
        amount -= used;
        allocated.set(event.periodId, (allocated.get(event.periodId) ?? 0) + used);
      }
      if (amount !== 0) {
        pending.set(event.periodId, (pending.get(event.periodId) ?? 0) + amount);
      }
      continue;
    }

    let amount = event.amount;
    if (openingDebt > 0) {
      const used = Math.min(openingDebt, amount);
      openingDebt -= used;
      amount -= used;
    }
    for (const id of sortedIds) {
      if (amount <= 0) break;
      const current = pending.get(id) ?? 0;
      if (current <= 0) continue;
      const used = Math.min(current, amount);
      pending.set(id, current - used);
      allocated.set(id, (allocated.get(id) ?? 0) + used);
      amount -= used;
    }
    if (amount > 0) credit += amount;
  }

  return periods.map((period) => {
    const items = ordered
      .filter((event) => event.periodId === period.id && event.kind === 'charge')
      .map((event) => event.item);
    const charges = Math.round(items.reduce((total, item) => total + item.amount, 0) * 100) / 100;
    const paid = Math.round((allocated.get(period.id) ?? 0) * 100) / 100;
    const owed = Math.round((pending.get(period.id) ?? 0) * 100) / 100;
    const status: StatementStatus =
      period.cutoff <= today ? 'closed' : period.start <= today ? 'open' : 'future';
    return {
      period,
      status,
      charges,
      paid,
      pending: owed,
      settled: owed <= 0.005,
      items,
    };
  });
}

export interface CardSummary {
  statements: Statement[];
  lastClosed: Statement | null;
  open: Statement | null;
  /** Saldo al corte pendiente: lo que hay que pagar ahora. */
  payable: number;
  /** Pendiente de periodos anteriores sin liquidar. */
  overdue: number;
  /** Cargos del periodo en curso, que irán al siguiente corte. */
  inProgress: number;
  dueDate: string | null;
  nextCutoff: string | null;
}

const summaryCache = new WeakMap<AppState, Map<string, CardSummary>>();

export function cardSummary(state: AppState, account: Account, today = toISO(new Date())): CardSummary {
  const cycle = account.cycle;
  const empty: CardSummary = {
    statements: [],
    lastClosed: null,
    open: null,
    payable: 0,
    overdue: 0,
    inProgress: 0,
    dueDate: null,
    nextCutoff: null,
  };
  if (!cycle || account.type !== 'credit_card') return empty;

  const cacheForState = summaryCache.get(state);
  const key = `${account.id}:${today}`;
  if (cacheForState?.has(key)) return cacheForState.get(key)!;

  const statements = buildStatements(
    state.transactions,
    account.id,
    cycle,
    today,
    account.initialBalance,
  );
  const closed = statements.filter((statement) => statement.status === 'closed');
  const lastClosed = closed.length > 0 ? closed[closed.length - 1] : null;
  const openStatement = statements.find((statement) => statement.status === 'open') ?? null;

  const summary: CardSummary = {
    statements,
    lastClosed,
    open: openStatement,
    payable: lastClosed?.pending ?? 0,
    overdue: closed
      .slice(0, Math.max(0, closed.length - 1))
      .reduce((total, statement) => total + statement.pending, 0),
    inProgress: openStatement?.charges ?? 0,
    dueDate: lastClosed?.period.due ?? null,
    nextCutoff: openStatement?.period.cutoff ?? null,
  };

  const next = cacheForState ?? new Map<string, CardSummary>();
  next.set(key, summary);
  summaryCache.set(state, next);
  return summary;
}
