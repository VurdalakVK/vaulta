export type AccountType =
  | 'checking'
  | 'savings'
  | 'credit_card'
  | 'investment'
  | 'cash'
  | 'property'
  | 'loan';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  institution: string;
  color: string;
  currency: string;
  /** Balances are signed: debt on a card or a loan is negative. */
  initialBalance: number;
  creditLimit?: number;
  archived: boolean;
  hiddenOnDashboard: boolean;
  createdAt: string;
  /** Rendimiento de una cuenta de ahorro. */
  interest?: InterestRule | null;
  /** Ciclo de facturación de una tarjeta de crédito. */
  cycle?: CardCycle | null;
  /** Condiciones opcionales de tasa y pago mínimo de una tarjeta. */
  cardTerms?: CardTerms | null;
}

/** Condiciones de financiación rotativa de una tarjeta de crédito. */
export interface CardTerms {
  /** Tasa de interés anual (TIN/CAT) en porcentaje, ej. 36 = 36 %. */
  annualRate?: number;
  /** Porcentaje de pago mínimo sobre saldo al corte, ej. 5 = 5 %. */
  minPaymentPct?: number;
  /** Pago mínimo mínimo en moneda. */
  minPaymentFloor?: number;
}

/** Días del mes en que cierra el periodo y en que vence el pago. */
export interface CardCycle {
  cutoffDay: number;
  dueDay: number;
}

/** Compra a meses sin intereses: reparte el cargo en cuotas mensuales. */
export interface Financing {
  months: number;
  /** Cuotas marcadas como pagadas/adelantadas manualmente. */
  settledMonths?: number;
  /** Fecha (yyyy-mm-dd) en la que se liquidó anticipadamente el resto. */
  settledEarlyAt?: string;
}

export type RecurringFrequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'annual';

export interface RecurringItem {
  id: string;
  name: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  accountId: string;
  transferAccountId?: string;
  categoryId: string | null;
  frequency: RecurringFrequency;
  /** Próxima fecha programada (yyyy-mm-dd). */
  nextDate: string;
  lastPostedDate?: string;
  /** Si existe, al registrar la recurrente suma al objetivo indicado. */
  goalId?: string | null;
  active: boolean;
  notes?: string;
}

export type InterestBasis = 'nominal' | 'effective';
export type InterestFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual';

export interface InterestRule {
  enabled: boolean;
  /** Porcentaje anual: 7 = 7 %. */
  annualRate: number;
  /** nominal = TIN/365 · effective = TAE repartida en 365 días. */
  basis: InterestBasis;
  /** Cada cuánto se abona al saldo. */
  frequency: InterestFrequency;
  /** Desde cuándo devenga (inclusive). */
  startDate: string;
}

export type CategoryKind = 'expense' | 'income';

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  /** Monthly spending target, when the category is budgeted. */
  budget?: number;
}

export type TransactionType = 'expense' | 'income' | 'transfer';

export interface TransactionSplit {
  id: string;
  categoryId: string | null;
  amount: number;
  note?: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  /** yyyy-mm-dd */
  date: string;
  description: string;
  merchant: string;
  /** Always a positive magnitude; `type` carries the direction. */
  amount: number;
  type: TransactionType;
  categoryId: string | null;
  /** Desglose opcional entre varias categorías (su suma equivale a `amount`). */
  splits?: TransactionSplit[];
  /** Etiquetas libres (#viaje, #trabajo, etc.). */
  tags?: string[];
  notes?: string;
  /** Destination account for transfers. */
  transferAccountId?: string;
  excluded: boolean;
  source: 'manual' | 'imported';
  createdAt: string;
  /** Si existe, la compra se reparte en cuotas mensuales. */
  financing?: Financing | null;
}

export interface GoalContribution {
  id: string;
  /** yyyy-mm-dd */
  date: string;
  amount: number;
  note?: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  target: number;
  saved: number;
  deadline?: string;
  color: string;
  icon?: string;
  /** Si existe, el ahorro sigue el saldo real de esa cuenta. */
  linkedAccountId?: string | null;
  /** Si existe, el objetivo se calcula como N meses de gasto mensual medio. */
  emergencyMonths?: number | null;
  /** Destacado en el resumen del inicio y al principio de la lista. */
  pinned?: boolean;
  /** Historial de aportaciones/retiros. */
  contributions?: GoalContribution[];
}

export interface Rule {
  id: string;
  name: string;
  field: 'description' | 'merchant';
  match: 'contains' | 'startsWith' | 'equals';
  pattern: string;
  categoryId: string;
  enabled: boolean;
  appliedCount: number;
}

export type ThemeMode = 'dark' | 'light' | 'system';

export type MsiBudgetMode = 'purchase' | 'installments';

export interface Settings {
  displayName: string;
  currency: string;
  locale: string;
  theme: ThemeMode;
  privacyMode: boolean;
  msiBudgetMode?: MsiBudgetMode;
  lastBackupAt?: string;
}

export interface AppState {
  version: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  goals: SavingsGoal[];
  rules: Rule[];
  recurring: RecurringItem[];
  settings: Settings;
}
