import type { RecurringFrequency, RecurringItem } from './types';
import { daysInMonth, parseDate, toISO } from './format';

export const FREQUENCY_OPTIONS: Array<{ value: RecurringFrequency; label: string; short: string }> = [
  { value: 'weekly', label: 'Semanal', short: 'sem' },
  { value: 'biweekly', label: 'Quincenal', short: 'quinc' },
  { value: 'monthly', label: 'Mensual', short: 'mes' },
  { value: 'quarterly', label: 'Trimestral', short: 'trim' },
  { value: 'annual', label: 'Anual', short: 'año' },
];

export function frequencyLabel(frequency: RecurringFrequency) {
  return FREQUENCY_OPTIONS.find((f) => f.value === frequency)?.label ?? 'Mensual';
}

export function frequencyShort(frequency: RecurringFrequency) {
  return FREQUENCY_OPTIONS.find((f) => f.value === frequency)?.short ?? 'mes';
}

/** Avanza una fecha ISO según la frecuencia, ajustando fin de mes cuando aplica. */
export function advanceRecurringDate(iso: string, frequency: RecurringFrequency): string {
  const date = parseDate(iso);
  if (frequency === 'weekly') {
    date.setDate(date.getDate() + 7);
    return toISO(date);
  }
  if (frequency === 'biweekly') {
    date.setDate(date.getDate() + 14);
    return toISO(date);
  }
  const monthDelta = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const targetMonthIndex = date.getMonth() + monthDelta;
  const targetYear = date.getFullYear() + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const clampedDay = Math.min(date.getDate(), daysInMonth(targetYear, normalizedMonth));
  return toISO(new Date(targetYear, normalizedMonth, clampedDay));
}

/** Equivalente mensual para comparar compromisos de distinta frecuencia. */
export function monthlyEquivalent(amount: number, frequency: RecurringFrequency): number {
  switch (frequency) {
    case 'weekly':
      return (amount * 52) / 12;
    case 'biweekly':
      return (amount * 26) / 12;
    case 'monthly':
      return amount;
    case 'quarterly':
      return amount / 3;
    case 'annual':
      return amount / 12;
  }
}

export function daysUntil(iso: string, today = toISO(new Date())): number {
  const target = parseDate(iso).getTime();
  const base = parseDate(today).getTime();
  return Math.round((target - base) / 86_400_000);
}

export function recurringSummary(items: RecurringItem[], today = toISO(new Date())) {
  let monthlyExpense = 0;
  let monthlyIncome = 0;
  let monthlyTransfer = 0;
  let dueExpenseTotal = 0;
  const dueItems: RecurringItem[] = [];

  for (const item of items) {
    if (!item.active) continue;
    const eq = monthlyEquivalent(item.amount, item.frequency);
    if (item.type === 'expense') monthlyExpense += eq;
    else if (item.type === 'income') monthlyIncome += eq;
    else monthlyTransfer += eq;

    if (item.nextDate <= today) {
      dueItems.push(item);
      if (item.type === 'expense') dueExpenseTotal += item.amount;
    }
  }

  return {
    monthlyExpense: Math.round(monthlyExpense * 100) / 100,
    monthlyIncome: Math.round(monthlyIncome * 100) / 100,
    monthlyTransfer: Math.round(monthlyTransfer * 100) / 100,
    monthlyNet: Math.round((monthlyIncome - monthlyExpense) * 100) / 100,
    dueCount: dueItems.length,
    dueExpenseTotal: Math.round(dueExpenseTotal * 100) / 100,
    dueItems,
  };
}
