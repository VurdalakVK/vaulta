import type { Account, AppState, CardCycle } from './types';
import { currentBalances } from './analytics';
import {
  DEFAULT_CYCLE,
  cardSummary,
  periodForDate,
  type CardPeriod,
  type CardSummary,
} from './statement';
import { parseDate, toISO } from './format';

export interface CardAnalysis {
  account: Account;
  cycle: CardCycle;
  summary: CardSummary;
  balance: number;
  totalDebt: number;
  creditLimit: number | null;
  availableCredit: number | null;
  utilizationPct: number | null;
  utilizationTone: 'positive' | 'warning' | 'negative';
  payableNow: number;
  overdue: number;
  inProgressRegular: number;
  inProgressMsi: number;
  futureMsi: number;
  currentPeriod: CardPeriod;
  daysToCutoff: number;
  daysToDue: number;
  daysToPaymentDue: number | null;
  annualRate: number;
  hasCustomRate: boolean;
  minPaymentPct: number;
  estimatedMinPayment: number;
}

export interface CardsOverview {
  cards: CardAnalysis[];
  bestCardToBuy: CardAnalysis | null;
  totalPayable: number;
  totalOverdue: number;
  totalInProgress: number;
  totalDebt: number;
  totalLimit: number;
  totalAvailable: number;
  globalUtilizationPct: number | null;
  nextDue: { account: Account; dueDate: string; amount: number; daysLeft: number } | null;
}

export interface CardInterestSimulation {
  statementBalance: number;
  paymentAmount: number;
  unpaidBalance: number;
  avoidsInterest: boolean;
  monthlyInterest: number;
  monthsToPayoff: number | null;
  totalInterestPaid: number;
  neverPaysOff: boolean;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function diffDays(fromISO: string, toDateISO: string): number {
  const from = parseDate(fromISO).getTime();
  const to = parseDate(toDateISO).getTime();
  return Math.round((to - from) / 86_400_000);
}

export function buildCardsOverview(
  state: AppState,
  today = toISO(new Date()),
): CardsOverview {
  const balances = currentBalances(state);
  const creditCards = state.accounts.filter(
    (acc) => !acc.archived && acc.type === 'credit_card',
  );

  const cards: CardAnalysis[] = creditCards.map((account) => {
    const cycle = account.cycle ?? DEFAULT_CYCLE;
    const summary = account.cycle
      ? cardSummary(state, account, today)
      : cardSummary(state, { ...account, cycle }, today);

    const balance = round2(balances[account.id] ?? 0);
    const totalDebt = round2(Math.abs(Math.min(0, balance)));
    const creditLimit =
      account.creditLimit && account.creditLimit > 0 ? account.creditLimit : null;
    const availableCredit =
      creditLimit !== null ? round2(Math.max(0, creditLimit - totalDebt)) : null;
    const utilizationPct =
      creditLimit !== null ? Math.min(100, (totalDebt / creditLimit) * 100) : null;
    const utilizationTone: CardAnalysis['utilizationTone'] =
      utilizationPct === null
        ? 'positive'
        : utilizationPct > 70
          ? 'negative'
          : utilizationPct >= 30
            ? 'warning'
            : 'positive';

    const openItems = summary.open?.items ?? [];
    let inProgressMsi = 0;
    let inProgressRegular = 0;
    for (const item of openItems) {
      if (item.installment) inProgressMsi += item.amount;
      else inProgressRegular += item.amount;
    }
    inProgressMsi = round2(inProgressMsi);
    inProgressRegular = round2(inProgressRegular);

    const futureMsi = round2(
      summary.statements
        .filter((st) => st.status === 'future')
        .reduce((acc, st) => acc + st.charges, 0),
    );

    const currentPeriod = periodForDate(cycle, today);
    const daysToCutoff = Math.max(0, diffDays(today, currentPeriod.cutoff));
    const daysToDue = Math.max(0, diffDays(today, currentPeriod.due));
    const daysToPaymentDue =
      summary.payable > 0 && summary.dueDate ? diffDays(today, summary.dueDate) : null;

    const annualRate = account.cardTerms?.annualRate ?? 36;
    const hasCustomRate = !!(account.cardTerms?.annualRate && account.cardTerms.annualRate > 0);
    const minPaymentPct = account.cardTerms?.minPaymentPct ?? 5;
    const minFloor = account.cardTerms?.minPaymentFloor ?? 20;
    const payableNow = round2(summary.payable);
    const estimatedMinPayment =
      payableNow > 0
        ? round2(Math.min(payableNow, Math.max(minFloor, payableNow * (minPaymentPct / 100))))
        : 0;

    return {
      account,
      cycle,
      summary,
      balance,
      totalDebt,
      creditLimit,
      availableCredit,
      utilizationPct,
      utilizationTone,
      payableNow,
      overdue: round2(summary.overdue),
      inProgressRegular,
      inProgressMsi,
      futureMsi,
      currentPeriod,
      daysToCutoff,
      daysToDue,
      daysToPaymentDue,
      annualRate,
      hasCustomRate,
      minPaymentPct,
      estimatedMinPayment,
    };
  });

  // Mejor tarjeta para comprar hoy: prioriza tarjetas por debajo de 70% de uso con más días hasta vencimiento
  const healthyCards = cards.filter((c) => (c.utilizationPct ?? 0) < 70);
  const pool = healthyCards.length > 0 ? healthyCards : cards;
  const bestCardToBuy =
    pool.slice().sort((a, b) => {
      if (b.daysToDue !== a.daysToDue) return b.daysToDue - a.daysToDue;
      return (a.utilizationPct ?? 0) - (b.utilizationPct ?? 0);
    })[0] ?? null;

  const totalPayable = round2(cards.reduce((acc, c) => acc + c.payableNow, 0));
  const totalOverdue = round2(cards.reduce((acc, c) => acc + c.overdue, 0));
  const totalInProgress = round2(cards.reduce((acc, c) => acc + c.summary.inProgress, 0));
  const totalDebt = round2(cards.reduce((acc, c) => acc + c.totalDebt, 0));
  const cardsWithLimit = cards.filter((c) => c.creditLimit !== null);
  const totalLimit = round2(cardsWithLimit.reduce((acc, c) => acc + (c.creditLimit ?? 0), 0));
  const totalAvailable = round2(
    cardsWithLimit.reduce((acc, c) => acc + (c.availableCredit ?? 0), 0),
  );
  const globalUtilizationPct =
    totalLimit > 0 ? Math.min(100, (totalDebt / totalLimit) * 100) : null;

  const upcomingPayables = cards
    .filter((c) => c.payableNow > 0.005 && c.summary.dueDate)
    .map((c) => ({
      account: c.account,
      dueDate: c.summary.dueDate!,
      amount: c.payableNow,
      daysLeft: diffDays(today, c.summary.dueDate!),
    }))
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));

  return {
    cards,
    bestCardToBuy,
    totalPayable,
    totalOverdue,
    totalInProgress,
    totalDebt,
    totalLimit,
    totalAvailable,
    globalUtilizationPct,
    nextDue: upcomingPayables[0] ?? null,
  };
}

export function simulateCardInterest(params: {
  statementBalance: number;
  paymentAmount: number;
  annualRate: number;
}): CardInterestSimulation {
  const statementBalance = Math.max(0, round2(params.statementBalance));
  const paymentAmount = Math.max(0, Math.min(statementBalance, round2(params.paymentAmount)));
  const unpaidBalance = round2(Math.max(0, statementBalance - paymentAmount));
  const avoidsInterest = unpaidBalance <= 0.01;
  const monthlyRate = Math.max(0, params.annualRate) / 100 / 12;

  if (avoidsInterest || statementBalance <= 0) {
    return {
      statementBalance,
      paymentAmount,
      unpaidBalance: 0,
      avoidsInterest: true,
      monthlyInterest: 0,
      monthsToPayoff: statementBalance > 0 ? 1 : 0,
      totalInterestPaid: 0,
      neverPaysOff: false,
    };
  }

  const monthlyInterest = round2(unpaidBalance * monthlyRate);
  if (paymentAmount <= 0 || paymentAmount <= monthlyInterest) {
    return {
      statementBalance,
      paymentAmount,
      unpaidBalance,
      avoidsInterest: false,
      monthlyInterest,
      monthsToPayoff: null,
      totalInterestPaid: 0,
      neverPaysOff: true,
    };
  }

  let balance = unpaidBalance;
  let months = 1;
  let totalInterest = monthlyInterest;
  balance = round2(balance + monthlyInterest);

  while (balance > 0.01 && months < 120) {
    const pay = Math.min(balance, paymentAmount);
    balance = round2(balance - pay);
    if (balance <= 0.01) break;
    const interest = round2(balance * monthlyRate);
    totalInterest = round2(totalInterest + interest);
    balance = round2(balance + interest);
    months += 1;
  }

  return {
    statementBalance,
    paymentAmount,
    unpaidBalance,
    avoidsInterest: false,
    monthlyInterest,
    monthsToPayoff: balance > 0.01 ? null : months,
    totalInterestPaid: totalInterest,
    neverPaysOff: balance > 0.01,
  };
}
