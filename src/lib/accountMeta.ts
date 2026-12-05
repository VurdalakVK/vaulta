import type { AccountType } from './types';

export const accountTypeMeta: Record<AccountType, { label: string; icon: string; sign: 1 | -1 }> = {
  checking: { label: 'Cuenta corriente', icon: 'Wallet', sign: 1 },
  savings: { label: 'Ahorro', icon: 'PiggyBank', sign: 1 },
  credit_card: { label: 'Tarjeta', icon: 'CreditCard', sign: -1 },
  investment: { label: 'Inversión', icon: 'TrendingUp', sign: 1 },
  cash: { label: 'Efectivo', icon: 'Banknote', sign: 1 },
  property: { label: 'Inmueble', icon: 'Building2', sign: 1 },
  loan: { label: 'Préstamo', icon: 'Landmark', sign: -1 },
};

export const ACCOUNT_TYPE_OPTIONS = Object.entries(accountTypeMeta).map(([value, meta]) => ({
  value: value as AccountType,
  label: meta.label,
}));

export const CATEGORY_COLORS = [
  '#22c55e',
  '#f59e0b',
  '#fb7185',
  '#38bdf8',
  '#a78bfa',
  '#f472b6',
  '#2dd4bf',
  '#818cf8',
  '#fbbf24',
  '#60a5fa',
  '#94a3b8',
  '#f97316',
  '#34d399',
  '#22d3ee',
  '#a3e635',
  '#e879f9',
];
