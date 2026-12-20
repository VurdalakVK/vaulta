import type { AppState } from './types';
import { currentBalances } from './analytics';
import { advanceRecurringDate } from './recurring';
import { cardSummary } from './statement';
import { parseDate, toISO } from './format';

export interface LiquidityEvent {
  id: string;
  date: string;
  label: string;
  delta: number;
  kind: 'income' | 'expense' | 'transfer' | 'card_due';
  accountName: string;
}

export interface LiquidityPoint {
  date: string;
  balance: number;
  delta: number;
  events: LiquidityEvent[];
}

export interface LiquidityReport {
  startingBalance: number;
  endingBalance: number;
  minBalance: number;
  minDate: string;
  totalInflows: number;
  totalOutflows: number;
  shortfallCount: number;
  points: LiquidityPoint[];
  events: LiquidityEvent[];
}

function addDaysISO(iso: string, days: number): string {
  const dt = parseDate(iso);
  dt.setDate(dt.getDate() + days);
  return toISO(dt);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function buildLiquidityProjection(
  state: AppState,
  opts: { days?: number; includeSavings?: boolean; today?: string } = {},
): LiquidityReport {
  const days = opts.days ?? 30;
  const includeSavings = opts.includeSavings ?? false;
  const today = opts.today ?? toISO(new Date());
  const endISO = addDaysISO(today, days);

  const balances = currentBalances(state);
  const liquidAccounts = state.accounts.filter(
    (acc) =>
      !acc.archived &&
      (acc.type === 'checking' ||
        acc.type === 'cash' ||
        (includeSavings && acc.type === 'savings')),
  );
  const liquidIds = new Set(liquidAccounts.map((a) => a.id));
  const accountMap = new Map(state.accounts.map((a) => [a.id, a]));

  const startingBalance = round2(
    liquidAccounts.reduce((acc, account) => acc + (balances[account.id] ?? 0), 0),
  );

  const events: LiquidityEvent[] = [];

  // 1. Recurrentes activos dentro del horizonte
  for (const item of state.recurring) {
    if (!item.active) continue;
    let cursor = item.nextDate;
    for (let guard = 0; guard < 40; guard += 1) {
      if (cursor > endISO) break;
      const effectiveDate = cursor < today ? today : cursor;
      const srcIn = liquidIds.has(item.accountId);
      const dstIn = item.transferAccountId ? liquidIds.has(item.transferAccountId) : false;

      let delta = 0;
      if (item.type === 'income' && srcIn) delta = item.amount;
      else if (item.type === 'expense' && srcIn) delta = -item.amount;
      else if (item.type === 'transfer') {
        if (srcIn && !dstIn) delta = -item.amount;
        else if (!srcIn && dstIn) delta = item.amount;
      }

      if (delta !== 0) {
        events.push({
          id: `rec:${item.id}:${cursor}`,
          date: effectiveDate,
          label: cursor < today ? `${item.name} (vencido)` : item.name,
          delta: round2(delta),
          kind: item.type,
          accountName: accountMap.get(item.accountId)?.name ?? 'Cuenta',
        });
      }

      const next = advanceRecurringDate(cursor, item.frequency);
      if (next <= cursor) break;
      cursor = next;
    }
  }

  // 2. Pagos pendientes / próximos de tarjetas de crédito
  const cards = state.accounts.filter(
    (acc) => !acc.archived && acc.type === 'credit_card' && !!acc.cycle,
  );
  for (const card of cards) {
    const summary = cardSummary(state, card, today);
    if (summary.payable > 0.005 && summary.dueDate) {
      const due = summary.dueDate < today ? today : summary.dueDate;
      if (due <= endISO) {
        events.push({
          id: `card:payable:${card.id}`,
          date: due,
          label:
            summary.dueDate < today
              ? `Pago ${card.name} (vencido)`
              : `Pago corte ${card.name}`,
          delta: -round2(summary.payable),
          kind: 'card_due',
          accountName: card.name,
        });
      }
    }
    if (summary.open && summary.open.pending > 0.005) {
      const openDue = summary.open.period.due;
      if (openDue >= today && openDue <= endISO) {
        events.push({
          id: `card:open:${card.id}`,
          date: openDue,
          label: `Próx. corte ${card.name}`,
          delta: -round2(summary.open.pending),
          kind: 'card_due',
          accountName: card.name,
        });
      }
    }
  }

  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.delta - b.delta));

  const byDate = new Map<string, LiquidityEvent[]>();
  for (const ev of events) {
    const bucket = byDate.get(ev.date);
    if (bucket) bucket.push(ev);
    else byDate.set(ev.date, [ev]);
  }

  const points: LiquidityPoint[] = [];
  let running = startingBalance;
  let minBalance = startingBalance;
  let minDate = today;
  let totalInflows = 0;
  let totalOutflows = 0;
  let shortfallCount = 0;

  for (let i = 0; i <= days; i += 1) {
    const date = addDaysISO(today, i);
    const dayEvents = byDate.get(date) ?? [];
    const dayDelta = round2(dayEvents.reduce((acc, ev) => acc + ev.delta, 0));
    running = round2(running + dayDelta);

    for (const ev of dayEvents) {
      if (ev.delta > 0) totalInflows += ev.delta;
      else totalOutflows += Math.abs(ev.delta);
    }

    if (running < minBalance) {
      minBalance = running;
      minDate = date;
    }
    if (running < 0) shortfallCount += 1;

    points.push({
      date,
      balance: running,
      delta: dayDelta,
      events: dayEvents,
    });
  }

  return {
    startingBalance,
    endingBalance: running,
    minBalance,
    minDate,
    totalInflows: round2(totalInflows),
    totalOutflows: round2(totalOutflows),
    shortfallCount,
    points,
    events,
  };
}
