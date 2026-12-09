import type { Account, AppState, Category, InterestRule, RecurringItem, Rule, SavingsGoal, Transaction } from './types';
import { interestTotalFor } from './interest';
import { buildStatements } from './statement';

/** Ciclo de facturación de la tarjeta de la demo. */
const CARD_CYCLE = { cutoffDay: 20, dueDay: 10 };
import { mulberry32 } from './utils';
import { daysInMonth, monthKeyOf, toISO } from './format';

export const CATEGORY_DEFS: Array<Omit<Category, 'id'> & { id: string }> = [
  // Expense
  { id: 'cat_vivienda', name: 'Vivienda', kind: 'expense', icon: 'House', color: '#f59e0b', budget: 1250 },
  { id: 'cat_suministros', name: 'Suministros', kind: 'expense', icon: 'Zap', color: '#eab308', budget: 220 },
  { id: 'cat_super', name: 'Supermercado', kind: 'expense', icon: 'ShoppingBasket', color: '#22c55e', budget: 520 },
  { id: 'cat_restaurantes', name: 'Restaurantes', kind: 'expense', icon: 'UtensilsCrossed', color: '#fb7185', budget: 260 },
  { id: 'cat_transporte', name: 'Transporte', kind: 'expense', icon: 'Car', color: '#38bdf8', budget: 180 },
  { id: 'cat_suscripciones', name: 'Suscripciones', kind: 'expense', icon: 'Repeat', color: '#a78bfa', budget: 85 },
  { id: 'cat_compras', name: 'Compras', kind: 'expense', icon: 'ShoppingBag', color: '#f472b6', budget: 200 },
  { id: 'cat_salud', name: 'Salud', kind: 'expense', icon: 'HeartPulse', color: '#2dd4bf', budget: 90 },
  { id: 'cat_ocio', name: 'Ocio', kind: 'expense', icon: 'Gamepad2', color: '#818cf8', budget: 120 },
  { id: 'cat_viajes', name: 'Viajes', kind: 'expense', icon: 'Plane', color: '#fbbf24', budget: 150 },
  { id: 'cat_educacion', name: 'Educación', kind: 'expense', icon: 'GraduationCap', color: '#60a5fa', budget: 60 },
  { id: 'cat_seguros', name: 'Seguros', kind: 'expense', icon: 'ShieldCheck', color: '#94a3b8', budget: 110 },
  { id: 'cat_impuestos', name: 'Impuestos', kind: 'expense', icon: 'Landmark', color: '#f97316' },
  { id: 'cat_otros', name: 'Otros gastos', kind: 'expense', icon: 'MoreHorizontal', color: '#9ca3af', budget: 60 },
  // Income
  { id: 'cat_nomina', name: 'Nómina', kind: 'income', icon: 'Briefcase', color: '#34d399' },
  { id: 'cat_freelance', name: 'Freelance', kind: 'income', icon: 'Laptop', color: '#22d3ee' },
  { id: 'cat_inversiones', name: 'Inversiones', kind: 'income', icon: 'TrendingUp', color: '#a3e635' },
  { id: 'cat_reembolsos', name: 'Reembolsos', kind: 'income', icon: 'Undo2', color: '#94a3b8' },
  { id: 'cat_intereses', name: 'Intereses', kind: 'income', icon: 'Coins', color: '#10b981' },
];

const ACCOUNT_DEFS: Array<Omit<Account, 'initialBalance' | 'createdAt'>> = [
  {
    id: 'acc_corriente',
    name: 'Cuenta corriente',
    type: 'checking',
    institution: 'BBVA',
    color: '#38bdf8',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: false,
  },
  {
    id: 'acc_ahorro',
    name: 'Cuenta ahorro',
    type: 'savings',
    institution: 'ING',
    color: '#34d399',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: false,
  },
  {
    id: 'acc_tarjeta',
    name: 'Tarjeta Visa',
    type: 'credit_card',
    institution: 'BBVA',
    color: '#a78bfa',
    currency: 'EUR',
    creditLimit: 9000,
    cycle: { cutoffDay: 20, dueDay: 10 },
    archived: false,
    hiddenOnDashboard: false,
  },
  {
    id: 'acc_inversion',
    name: 'Cartera indexada',
    type: 'investment',
    institution: 'MyInvestor',
    color: '#fbbf24',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: false,
  },
  {
    id: 'acc_efectivo',
    name: 'Efectivo',
    type: 'cash',
    institution: 'Cartera',
    color: '#94a3b8',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: true,
  },
  {
    id: 'acc_vivienda',
    name: 'Vivienda',
    type: 'property',
    institution: 'Valor de mercado',
    color: '#2dd4bf',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: false,
  },
  {
    id: 'acc_hipoteca',
    name: 'Hipoteca',
    type: 'loan',
    institution: 'Santander',
    color: '#fb7185',
    currency: 'EUR',
    archived: false,
    hiddenOnDashboard: false,
  },
];

/** Target balances today; the seed back-solves the opening balances from them. */
const TARGET_BALANCES: Record<string, number> = {
  acc_corriente: 6420,
  acc_ahorro: 18400,
  acc_inversion: 26350,
  acc_efectivo: 210,
  acc_vivienda: 248000,
  acc_hipoteca: -148300,
};

/**
 * La tarjeta no se ajusta a un objetivo: su deuda es la que sale de sus
 * movimientos, para que los estados de cuenta cuadren con el saldo.
 */
const FIXED_OPENING: Record<string, number> = {
  acc_tarjeta: 0,
};

interface MerchantDef {
  name: string;
  category: string;
  min: number;
  max: number;
  weight: number;
  account: 'checking' | 'card' | 'cash' | 'any';
}

const MERCHANTS: MerchantDef[] = [
  // Supermercado
  { name: 'Mercadona', category: 'cat_super', min: 18, max: 96, weight: 9, account: 'any' },
  { name: 'Lidl', category: 'cat_super', min: 12, max: 62, weight: 5, account: 'any' },
  { name: 'Carrefour', category: 'cat_super', min: 25, max: 118, weight: 3, account: 'checking' },
  { name: 'Frutería del barrio', category: 'cat_super', min: 6, max: 22, weight: 6, account: 'cash' },
  // Restaurantes
  { name: 'Starbucks', category: 'cat_restaurantes', min: 3.4, max: 7.9, weight: 6, account: 'card' },
  { name: 'Glovo', category: 'cat_restaurantes', min: 11, max: 38, weight: 5, account: 'card' },
  { name: 'Bar El Rincón', category: 'cat_restaurantes', min: 9, max: 34, weight: 4, account: 'any' },
  { name: 'Sushi Tokyo', category: 'cat_restaurantes', min: 22, max: 64, weight: 2, account: 'card' },
  { name: 'McDonald\'s', category: 'cat_restaurantes', min: 7, max: 18, weight: 3, account: 'card' },
  // Transporte
  { name: 'Metro de Madrid', category: 'cat_transporte', min: 1.5, max: 12.5, weight: 6, account: 'card' },
  { name: 'Repsol', category: 'cat_transporte', min: 38, max: 78, weight: 3, account: 'checking' },
  { name: 'Uber', category: 'cat_transporte', min: 8, max: 27, weight: 4, account: 'card' },
  { name: 'Renfe', category: 'cat_transporte', min: 14, max: 62, weight: 2, account: 'checking' },
  // Compras
  { name: 'Amazon', category: 'cat_compras', min: 12, max: 96, weight: 6, account: 'card' },
  { name: 'Zara', category: 'cat_compras', min: 25, max: 128, weight: 2, account: 'card' },
  { name: 'Decathlon', category: 'cat_compras', min: 18, max: 84, weight: 2, account: 'card' },
  { name: 'IKEA', category: 'cat_compras', min: 32, max: 210, weight: 1, account: 'checking' },
  { name: 'El Corte Inglés', category: 'cat_compras', min: 28, max: 168, weight: 1, account: 'card' },
  // Salud
  { name: 'Farmacia Central', category: 'cat_salud', min: 6, max: 42, weight: 3, account: 'cash' },
  { name: 'Clínica dental', category: 'cat_salud', min: 45, max: 145, weight: 1, account: 'checking' },
  // Ocio
  { name: 'Cines Yelmo', category: 'cat_ocio', min: 9, max: 26, weight: 2, account: 'card' },
  { name: 'Steam', category: 'cat_ocio', min: 8, max: 48, weight: 2, account: 'card' },
  { name: 'Ticketmaster', category: 'cat_ocio', min: 28, max: 92, weight: 1, account: 'card' },
  // Educación
  { name: 'Udemy', category: 'cat_educacion', min: 12, max: 24, weight: 2, account: 'card' },
  { name: 'Casa del Libro', category: 'cat_educacion', min: 12, max: 42, weight: 2, account: 'card' },
  // Viajes
  { name: 'Booking.com', category: 'cat_viajes', min: 88, max: 320, weight: 1, account: 'card' },
  { name: 'Ryanair', category: 'cat_viajes', min: 42, max: 168, weight: 1, account: 'card' },
  { name: 'Airbnb', category: 'cat_viajes', min: 110, max: 290, weight: 1, account: 'card' },
  // Otros
  { name: 'Café de especialidad', category: 'cat_restaurantes', min: 2.5, max: 5.5, weight: 4, account: 'cash' },
];

const SUBSCRIPTIONS = [
  { name: 'Netflix', amount: 12.99, day: 4, category: 'cat_suscripciones' },
  { name: 'Spotify Family', amount: 17.99, day: 8, category: 'cat_suscripciones' },
  { name: 'iCloud+ 2TB', amount: 9.99, day: 12, category: 'cat_suscripciones' },
  { name: 'Notion Plus', amount: 9.5, day: 15, category: 'cat_suscripciones' },
  { name: 'Amazon Prime', amount: 4.99, day: 18, category: 'cat_suscripciones' },
  { name: 'Gimnasio Altafit', amount: 29.9, day: 2, category: 'cat_suscripciones' },
];

function pick<T>(random: () => number, items: T[]): T {
  return items[Math.floor(random() * items.length)];
}

function weightedPick(random: () => number, items: MerchantDef[]) {
  const total = items.reduce((acc, item) => acc + item.weight, 0);
  let roll = random() * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

export function buildSeedState(): AppState {
  const random = mulberry32(20240517);
  const categories: Category[] = CATEGORY_DEFS.map((c) => ({ ...c }));
  const transactions: Transaction[] = [];

  const today = new Date();
  const historyMonths = 11;

  let counter = 0;
  const push = (
    tx: Omit<Transaction, 'id' | 'createdAt' | 'source' | 'excluded'> & {
      source?: Transaction['source'];
      excluded?: boolean;
    },
  ) => {
    counter += 1;
    transactions.push({
      ...tx,
      id: `tx_${`${counter}`.padStart(4, '0')}`,
      notes: tx.notes,
      excluded: tx.excluded ?? false,
      source: tx.source ?? 'imported',
      createdAt: new Date(`${tx.date}T09:00:00`).toISOString(),
    });
  };

  const accountFor = (kind: MerchantDef['account'], roll: number) => {
    if (kind === 'checking') return 'acc_corriente';
    if (kind === 'card') return 'acc_tarjeta';
    if (kind === 'cash') return 'acc_efectivo';
    if (roll < 0.55) return 'acc_tarjeta';
    if (roll < 0.9) return 'acc_corriente';
    return 'acc_efectivo';
  };

  for (let offset = historyMonths - 1; offset >= 0; offset -= 1) {
    const cursor = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    const year = cursor.getFullYear();
    const monthIndex = cursor.getMonth();
    const monthDays = new Date(year, monthIndex + 1, 0).getDate();
    const isCurrentMonth = monthIndex === today.getMonth() && year === today.getFullYear();
    const lastDay = isCurrentMonth ? today.getDate() : monthDays;
    const key = monthKeyOf(cursor);
    const day = (d: number) => `${key}-${`${Math.min(d, lastDay)}`.padStart(2, '0')}`;

    // Nómina
    if (lastDay >= 1) {
      const raise = 1 + (historyMonths - 1 - offset) * 0.004;
      push({
        accountId: 'acc_corriente',
        date: day(1),
        description: 'Nómina',
        merchant: 'Nimbus Studio S.L.',
        amount: round2(3180 * raise + (random() * 60 - 30)),
        type: 'income',
        categoryId: 'cat_nomina',
      });
    }

    // Freelance, occasionally
    if (random() > 0.62 && lastDay >= 12) {
      push({
        accountId: 'acc_corriente',
        date: day(8 + Math.floor(random() * 12)),
        description: 'Factura cliente — diseño web',
        merchant: pick(random, ['Estudio Norte', 'Cliente Freelance', 'Agencia Vela']),
        amount: round2(280 + random() * 720),
        type: 'income',
        categoryId: 'cat_freelance',
      });
    }

    // Alquiler / hipoteca
    push({
      accountId: 'acc_corriente',
      date: day(1),
      description: 'Cuota hipotecaria',
      merchant: 'Santander',
      amount: 612.44,
      type: 'expense',
      categoryId: 'cat_vivienda',
    });
    push({
      accountId: 'acc_hipoteca',
      date: day(1),
      description: 'Amortización de capital',
      merchant: 'Santander',
      amount: 412.18,
      type: 'income',
      categoryId: 'cat_otros',
    });

    // Suministros
    push({
      accountId: 'acc_corriente',
      date: day(5),
      description: 'Factura de luz',
      merchant: 'Iberdrola',
      amount: round2(58 + random() * 58),
      type: 'expense',
      categoryId: 'cat_suministros',
    });
    push({
      accountId: 'acc_corriente',
      date: day(9),
      description: 'Internet + fibra',
      merchant: 'Movistar',
      amount: 44.9,
      type: 'expense',
      categoryId: 'cat_suministros',
    });
    push({
      accountId: 'acc_corriente',
      date: day(14),
      description: 'Factura de agua',
      merchant: 'Canal de Isabel II',
      amount: round2(21 + random() * 16),
      type: 'expense',
      categoryId: 'cat_suministros',
    });

    // Seguros
    push({
      accountId: 'acc_corriente',
      date: day(10),
      description: 'Seguro del hogar',
      merchant: 'Mapfre',
      amount: 28.4,
      type: 'expense',
      categoryId: 'cat_seguros',
    });

    // Suscripciones
    for (const sub of SUBSCRIPTIONS) {
      push({
        accountId: 'acc_tarjeta',
        date: day(sub.day),
        description: sub.name,
        merchant: sub.name,
        amount: sub.amount,
        type: 'expense',
        categoryId: sub.category,
      });
    }

    // Ahorro automático (transferencia)
    if (lastDay >= 26) {
      push({
        accountId: 'acc_corriente',
        date: day(26),
        description: 'Ahorro automático',
        merchant: 'Traspaso interno',
        amount: 350,
        type: 'transfer',
        categoryId: null,
        transferAccountId: 'acc_ahorro',
      });
    }

    // Aportación a inversión, cada dos meses
    if (offset % 2 === 0 && lastDay >= 20) {
      push({
        accountId: 'acc_corriente',
        date: day(20),
        description: 'Aportación cartera indexada',
        merchant: 'MyInvestor',
        amount: 200,
        type: 'transfer',
        categoryId: null,
        transferAccountId: 'acc_inversion',
      });
    }

    // Pago de la tarjeta: se emite el día del vencimiento (10) y el importe se
    // rellena después con el cargo del corte que toca liquidar.
    if (lastDay >= 10) {
      push({
        accountId: 'acc_corriente',
        date: day(10),
        description: 'Pago tarjeta',
        merchant: 'BBVA',
        amount: 0,
        type: 'transfer',
        categoryId: null,
        transferAccountId: 'acc_tarjeta',
      });
    }

    // Compras financiadas a meses sin intereses
    if (offset === 5) {
      push({
        accountId: 'acc_tarjeta',
        date: day(12),
        description: 'Sofá IKEA a 6 meses',
        merchant: 'IKEA',
        amount: 1200,
        type: 'expense',
        categoryId: 'cat_compras',
        financing: { months: 6 },
      });
    }
    if (offset === 3) {
      push({
        accountId: 'acc_tarjeta',
        date: day(8),
        description: 'MacBook Air a 12 meses',
        merchant: 'Apple Store',
        amount: 2400,
        type: 'expense',
        categoryId: 'cat_compras',
        financing: { months: 12 },
      });
    }
    if (offset === 2) {
      push({
        accountId: 'acc_tarjeta',
        date: day(5),
        description: 'Seguro del coche a 3 meses',
        merchant: 'Mapfre',
        amount: 900,
        type: 'expense',
        categoryId: 'cat_seguros',
        financing: { months: 3 },
      });
    }

    // Compras variables
    const variableCount = 26 + Math.floor(random() * 12);
    for (let i = 0; i < variableCount; i += 1) {
      const dayNum = 1 + Math.floor(random() * lastDay);
      const merchant = weightedPick(random, MERCHANTS);
      const amount = round2(merchant.min + random() * (merchant.max - merchant.min));
      const accountId = accountFor(merchant.account, random());
      push({
        accountId,
        date: day(dayNum),
        description: merchant.name,
        merchant: merchant.name,
        amount,
        type: 'expense',
        categoryId: merchant.category,
      });
    }

    // Rentabilidad de mercado de la cartera: mueve el saldo pero no cuenta
    // como ingreso ni gasto, igual que en la vida real.
    const marketPct = (random() - 0.42) * 0.05;
    push({
      accountId: 'acc_inversion',
      date: day(monthDays),
      description: marketPct >= 0 ? 'Rentabilidad de la cartera' : 'Corrección de mercado',
      merchant: 'MyInvestor',
      amount: round2(Math.abs(24800 * marketPct)),
      type: marketPct >= 0 ? 'income' : 'expense',
      categoryId: marketPct >= 0 ? 'cat_inversiones' : 'cat_otros',
      excluded: true,
    });

    // Devoluciones puntuales
    if (random() > 0.7) {
      push({
        accountId: 'acc_tarjeta',
        date: day(1 + Math.floor(random() * lastDay)),
        description: 'Devolución Amazon',
        merchant: 'Amazon',
        amount: round2(12 + random() * 48),
        type: 'income',
        categoryId: 'cat_reembolsos',
      });
    }

    // Gastos grandes ocasionales
    if (randWith(random, 0.34)) {
      push({
        accountId: 'acc_corriente',
        date: day(11 + Math.floor(random() * 14)),
        description: 'Mantenimiento del hogar',
        merchant: pick(random, ['Fontanería Ruiz', 'Electricista Gómez', 'Reformas Amado']),
        amount: round2(85 + random() * 340),
        type: 'expense',
        categoryId: 'cat_vivienda',
      });
    }

    if (!isCurrentMonth && monthIndex === 5) {
      push({
        accountId: 'acc_corriente',
        date: day(22),
        description: 'Declaración de la renta',
        merchant: 'Agencia Tributaria',
        amount: round2(180 + random() * 260),
        type: 'expense',
        categoryId: 'cat_impuestos',
      });
    }
  }

  // Liquidar la tarjeta con el importe real de cada estado de cuenta
  transactions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  settleCardStatements(transactions, toISO(today));

  // Back-solve opening balances so today's balance matches the target.
  const opening = new Map(
    ACCOUNT_DEFS.map((def) => [
      def.id,
      def.id in FIXED_OPENING
        ? FIXED_OPENING[def.id]
        : round2((TARGET_BALANCES[def.id] ?? 0) - balanceDelta(transactions, def.id)),
    ]),
  );

  // La cuenta de ahorro devenga un 7 % nominal con abono diario desde el
  // principio del historial, para que se vea el efecto en la demo.
  const interestStart = toISO(
    new Date(today.getFullYear(), today.getMonth() - (historyMonths - 1), 1),
  );
  const interestRule: InterestRule = {
    enabled: true,
    annualRate: 7,
    basis: 'nominal',
    frequency: 'daily',
    startDate: interestStart,
  };

  const buildAccounts = (interestTotals: Map<string, number>): Account[] =>
    ACCOUNT_DEFS.map((def) => ({
      ...def,
      initialBalance: round2((opening.get(def.id) ?? 0) - (interestTotals.get(def.id) ?? 0)),
      createdAt: new Date(`${today.getFullYear() - 2}-01-15T10:00:00`).toISOString(),
      interest: def.id === 'acc_ahorro' ? interestRule : undefined,
    }));

  const recentDay = (monthsAgo: number, dayNum: number) => {
    const dt = new Date(today.getFullYear(), today.getMonth() - monthsAgo, Math.min(dayNum, 28));
    return toISO(dt);
  };

  const goals: SavingsGoal[] = [
    {
      id: 'goal_colchon',
      name: 'Colchón de seguridad',
      target: 20000,
      saved: 18400,
      color: '#34d399',
      icon: 'ShieldCheck',
      linkedAccountId: 'acc_ahorro',
      emergencyMonths: 6,
      pinned: true,
      contributions: [
        { id: 'gc_1', date: recentDay(0, 2), amount: 350, note: 'Ahorro automático' },
        { id: 'gc_2', date: recentDay(1, 26), amount: 350, note: 'Ahorro automático' },
      ],
    },
    {
      id: 'goal_viaje',
      name: 'Viaje a Japón',
      target: 4500,
      saved: 2150,
      deadline: nextYearMonth(4),
      color: '#f472b6',
      icon: 'Plane',
      pinned: true,
      contributions: [
        { id: 'gc_3', date: recentDay(0, 5), amount: 250, note: 'Reserva vuelos' },
        { id: 'gc_4', date: recentDay(1, 12), amount: 400, note: 'Aportación extra' },
        { id: 'gc_5', date: recentDay(2, 10), amount: 300 },
      ],
    },
    {
      id: 'goal_coche',
      name: 'Coche nuevo',
      target: 18000,
      saved: 5200,
      deadline: nextYearMonth(14),
      color: '#38bdf8',
      icon: 'Car',
      contributions: [
        { id: 'gc_6', date: recentDay(1, 15), amount: 500 },
        { id: 'gc_7', date: recentDay(2, 15), amount: 500 },
      ],
    },
    {
      id: 'goal_portatil',
      name: 'Portátil nuevo',
      target: 2200,
      saved: 1750,
      color: '#a78bfa',
      icon: 'Laptop',
      pinned: true,
      contributions: [
        { id: 'gc_8', date: recentDay(0, 3), amount: 200, note: 'Ya casi está' },
      ],
    },
  ];

  const rules: Rule[] = [
    {
      id: 'rule_mercadona',
      name: 'Supermercado Mercadona',
      field: 'description',
      match: 'contains',
      pattern: 'Mercadona',
      categoryId: 'cat_super',
      enabled: true,
      appliedCount: 42,
    },
    {
      id: 'rule_streaming',
      name: 'Suscripciones de vídeo',
      field: 'description',
      match: 'contains',
      pattern: 'Netflix',
      categoryId: 'cat_suscripciones',
      enabled: true,
      appliedCount: 11,
    },
    {
      id: 'rule_amazon',
      name: 'Amazon es compras',
      field: 'merchant',
      match: 'contains',
      pattern: 'Amazon',
      categoryId: 'cat_compras',
      enabled: true,
      appliedCount: 27,
    },
    {
      id: 'rule_uber',
      name: 'Uber es transporte',
      field: 'description',
      match: 'startsWith',
      pattern: 'Uber',
      categoryId: 'cat_transporte',
      enabled: true,
      appliedCount: 19,
    },
    {
      id: 'rule_farmacia',
      name: 'Farmacia es salud',
      field: 'description',
      match: 'contains',
      pattern: 'Farmacia',
      categoryId: 'cat_salud',
      enabled: true,
      appliedCount: 8,
    },
  ];

  const recurringDate = (dayOfMonth: number) => {
    const thisMonthDays = daysInMonth(today.getFullYear(), today.getMonth());
    const dThis = Math.min(dayOfMonth, thisMonthDays);
    if (dThis > today.getDate()) {
      return toISO(new Date(today.getFullYear(), today.getMonth(), dThis));
    }
    const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const nextDays = daysInMonth(nextMonth.getFullYear(), nextMonth.getMonth());
    return toISO(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(dayOfMonth, nextDays)));
  };

  const recurring: RecurringItem[] = [
    {
      id: 'rec_nomina',
      name: 'Nómina',
      merchant: 'Nimbus Studio S.L.',
      amount: 3320,
      type: 'income',
      accountId: 'acc_corriente',
      categoryId: 'cat_nomina',
      frequency: 'monthly',
      nextDate: recurringDate(1),
      active: true,
    },
    {
      id: 'rec_hipoteca',
      name: 'Cuota hipotecaria',
      merchant: 'Santander',
      amount: 612.44,
      type: 'expense',
      accountId: 'acc_corriente',
      categoryId: 'cat_vivienda',
      frequency: 'monthly',
      nextDate: recurringDate(1),
      active: true,
    },
    {
      id: 'rec_internet',
      name: 'Internet + fibra',
      merchant: 'Movistar',
      amount: 44.9,
      type: 'expense',
      accountId: 'acc_corriente',
      categoryId: 'cat_suministros',
      frequency: 'monthly',
      nextDate: recurringDate(9),
      active: true,
    },
    {
      id: 'rec_seguro_hogar',
      name: 'Seguro del hogar',
      merchant: 'Mapfre',
      amount: 28.4,
      type: 'expense',
      accountId: 'acc_corriente',
      categoryId: 'cat_seguros',
      frequency: 'monthly',
      nextDate: recurringDate(10),
      active: true,
    },
    {
      id: 'rec_ahorro',
      name: 'Ahorro automático',
      merchant: 'Traspaso interno',
      amount: 350,
      type: 'transfer',
      accountId: 'acc_corriente',
      transferAccountId: 'acc_ahorro',
      categoryId: null,
      frequency: 'monthly',
      nextDate: recurringDate(26),
      goalId: 'goal_colchon',
      active: true,
    },
    ...SUBSCRIPTIONS.map((sub, idx) => ({
      id: `rec_sub_${idx + 1}`,
      name: sub.name,
      merchant: sub.name,
      amount: sub.amount,
      type: 'expense' as const,
      accountId: 'acc_tarjeta',
      categoryId: sub.category,
      frequency: 'monthly' as const,
      nextDate: recurringDate(sub.day),
      active: true,
    })),
  ];

  const baseState: Omit<AppState, 'accounts'> = {
    version: 3,
    categories,
    transactions,
    goals,
    rules,
    recurring,
    settings: {
      displayName: 'Alejandro',
      currency: 'EUR',
      locale: 'es-ES',
      theme: 'dark',
      privacyMode: false,
    },
  };

  // Los intereses dependen del saldo y el saldo de los intereses: se resuelve
  // por aproximaciones sucesivas, que convergen al céntimo en dos pasadas.
  let interestTotals = new Map<string, number>();
  let accounts = buildAccounts(interestTotals);
  for (let pass = 0; pass < 5; pass += 1) {
    const candidate: AppState = { ...baseState, accounts };
    interestTotals = new Map(
      accounts
        .filter((account) => account.interest?.enabled)
        .map((account) => [account.id, interestTotalFor(candidate, account.id)]),
    );
    accounts = buildAccounts(interestTotals);
  }

  return { ...baseState, accounts };
}

function randWith(random: () => number, probability: number) {
  return random() < probability;
}

function nextYearMonth(monthsAhead: number) {
  const date = new Date();
  date.setMonth(date.getMonth() + monthsAhead);
  return toISO(date);
}

function balanceDelta(transactions: Transaction[], accountId: string) {
  let total = 0;
  for (const tx of transactions) {
    if (tx.type === 'transfer') {
      if (tx.accountId === accountId) total -= tx.amount;
      if (tx.transferAccountId === accountId) total += tx.amount;
      continue;
    }
    if (tx.accountId !== accountId) continue;
    total += tx.type === 'income' ? tx.amount : -tx.amount;
  }
  return total;
}

/**
 * Cada pago de la tarjeta liquida el estado de cuenta que vencía ese día. Los
 * cortes cuyo vencimiento aún no ha llegado quedan pendientes, que es lo que
 * interesa mostrar en la demo.
 */
function settleCardStatements(transactions: Transaction[], todayISO: string) {
  const cardId = 'acc_tarjeta';
  const statements = buildStatements(transactions, cardId, CARD_CYCLE, todayISO);

  for (const statement of statements) {
    if (statement.charges <= 0) continue;
    const payment = transactions.find(
      (tx) =>
        tx.type === 'transfer' &&
        tx.transferAccountId === cardId &&
        tx.date === statement.period.due &&
        tx.amount === 0,
    );
    if (payment) payment.amount = round2(statement.charges);
  }

  // Fuera los pagos que no llegaron a liquidar nada (importe cero).
  for (let index = transactions.length - 1; index >= 0; index -= 1) {
    const tx = transactions[index];
    if (tx.type === 'transfer' && tx.transferAccountId === cardId && tx.amount === 0) {
      transactions.splice(index, 1);
    }
  }
}
