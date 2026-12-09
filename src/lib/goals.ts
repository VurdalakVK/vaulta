import type { AppState, SavingsGoal } from './types';
import { cashflowSeries } from './analytics';
import { addMonths, toISO } from './format';

export type GoalPaceStatus = 'done' | 'ahead' | 'on_track' | 'behind' | null;

export interface GoalMetrics {
  effectiveTarget: number;
  effectiveSaved: number;
  remaining: number;
  progress: number;
  done: boolean;
  monthsLeft: number | null;
  requiredPerMonth: number | null;
  thisMonthContributed: number;
  paceStatus: GoalPaceStatus;
  paceLabel: string | null;
  isLinked: boolean;
  isEmergency: boolean;
}

export function averageMonthlyExpense(state: AppState, months = 6): number {
  const series = cashflowSeries(state, months).filter((point) => point.expense > 0);
  if (series.length === 0) return 0;
  const total = series.reduce((acc, point) => acc + point.expense, 0);
  return Math.round((total / series.length) * 100) / 100;
}

export function averageMonthlySavings(state: AppState, months = 6): number {
  const series = cashflowSeries(state, months).filter(
    (point) => point.income > 0 || point.expense > 0,
  );
  if (series.length === 0) return 0;
  const total = series.reduce((acc, point) => acc + point.net, 0);
  return Math.round((total / series.length) * 100) / 100;
}

export function monthsUntilDeadline(deadline?: string, today = toISO(new Date())): number | null {
  if (!deadline) return null;
  const [ty, tm] = deadline.split('-').map(Number);
  const [ny, nm] = today.split('-').map(Number);
  if (!ty || !tm || !ny || !nm) return null;
  const diff = (ty - ny) * 12 + (tm - nm);
  return Math.max(1, diff);
}

export function projectGoalCompletion(
  remaining: number,
  monthlyAmount: number,
  today = toISO(new Date()),
): { monthsNeeded: number; estimatedMonth: string } | null {
  if (remaining <= 0.005) return { monthsNeeded: 0, estimatedMonth: today.slice(0, 7) };
  if (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0) return null;
  const monthsNeeded = Math.ceil(remaining / monthlyAmount);
  const estimatedMonth = addMonths(today.slice(0, 7), monthsNeeded);
  return { monthsNeeded, estimatedMonth };
}

export function resolveGoalMetrics(
  goal: SavingsGoal,
  ctx: {
    balances: Record<string, number>;
    avgMonthlyExpense: number;
    avgMonthlySavings: number;
    today?: string;
  },
): GoalMetrics {
  const today = ctx.today ?? toISO(new Date());
  const currentMonth = today.slice(0, 7);
  const isLinked = !!goal.linkedAccountId;
  const isEmergency = !!(goal.emergencyMonths && goal.emergencyMonths > 0);

  const effectiveTarget =
    isEmergency && ctx.avgMonthlyExpense > 0
      ? Math.round(ctx.avgMonthlyExpense * (goal.emergencyMonths ?? 1) * 100) / 100
      : goal.target;

  const effectiveSaved = isLinked
    ? Math.max(0, Math.round((ctx.balances[goal.linkedAccountId!] ?? 0) * 100) / 100)
    : goal.saved;

  const remaining = Math.max(0, Math.round((effectiveTarget - effectiveSaved) * 100) / 100);
  const progress = effectiveTarget > 0 ? Math.min(100, (effectiveSaved / effectiveTarget) * 100) : 0;
  const done = effectiveTarget > 0 && effectiveSaved >= effectiveTarget;
  const monthsLeft = monthsUntilDeadline(goal.deadline, today);
  const requiredPerMonth = monthsLeft && !done ? remaining / monthsLeft : null;

  const contributions = goal.contributions ?? [];
  const thisMonthContributed = Math.round(
    contributions
      .filter((entry) => entry.date.slice(0, 7) === currentMonth)
      .reduce((acc, entry) => acc + entry.amount, 0) * 100,
  ) / 100;

  // Ritmo reciente: media de los últimos 3 meses con aportes o capacidad de ahorro general
  const threeMonthsAgo = addMonths(currentMonth, -2);
  const recentContribs = contributions.filter((entry) => entry.date.slice(0, 7) >= threeMonthsAgo);
  const recentSum = recentContribs.reduce((acc, entry) => acc + entry.amount, 0);
  const recentPace = recentContribs.length > 0 ? recentSum / 3 : Math.max(0, ctx.avgMonthlySavings);

  let paceStatus: GoalPaceStatus = null;
  let paceLabel: string | null = null;
  if (done) {
    paceStatus = 'done';
    paceLabel = 'Completado';
  } else if (goal.deadline && requiredPerMonth !== null) {
    if (goal.deadline < today) {
      paceStatus = 'behind';
      paceLabel = 'Fecha vencida';
    } else if (recentPace >= requiredPerMonth * 1.05) {
      paceStatus = 'ahead';
      paceLabel = 'Adelantado';
    } else if (recentPace >= requiredPerMonth * 0.75) {
      paceStatus = 'on_track';
      paceLabel = 'En ritmo';
    } else {
      paceStatus = 'behind';
      paceLabel = 'Por debajo';
    }
  }

  return {
    effectiveTarget,
    effectiveSaved,
    remaining,
    progress,
    done,
    monthsLeft,
    requiredPerMonth,
    thisMonthContributed,
    paceStatus,
    paceLabel,
    isLinked,
    isEmergency,
  };
}
