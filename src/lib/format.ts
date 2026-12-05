const currencySymbols: Record<string, string> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  MXN: 'MX$',
  ARS: 'AR$',
  COP: 'COL$',
  CLP: 'CLP$',
  BRL: 'R$',
};

export const CURRENCIES = [
  { code: 'EUR', label: 'Euro (€)', locale: 'es-ES' },
  { code: 'USD', label: 'Dólar estadounidense ($)', locale: 'en-US' },
  { code: 'GBP', label: 'Libra esterlina (£)', locale: 'en-GB' },
  { code: 'MXN', label: 'Peso mexicano (MX$)', locale: 'es-MX' },
  { code: 'ARS', label: 'Peso argentino (AR$)', locale: 'es-AR' },
  { code: 'COP', label: 'Peso colombiano (COL$)', locale: 'es-CO' },
  { code: 'CLP', label: 'Peso chileno (CLP$)', locale: 'es-CL' },
  { code: 'BRL', label: 'Real brasileño (R$)', locale: 'pt-BR' },
];

export function symbolFor(currency: string) {
  return currencySymbols[currency] ?? currency;
}

/**
 * Global mask for privacy mode. Lives at module level on purpose: every money
 * formatter in the app goes through here, so no screen can leak an amount by
 * rendering a raw string instead of the <Money> component.
 */
let maskAmounts = false;

export function setMaskAmounts(value: boolean) {
  maskAmounts = value;
}

export function isMaskingAmounts() {
  return maskAmounts;
}

const MASK = '•••••';

export function formatMoney(
  value: number,
  opts: {
    currency?: string;
    locale?: string;
    compact?: boolean;
    decimals?: boolean;
    sign?: boolean;
    raw?: boolean;
  } = {},
) {
  const { currency = 'EUR', locale = 'es-ES', compact = false, decimals = false, sign = false, raw = false } = opts;
  if (maskAmounts && !raw) return MASK;
  const abs = Math.abs(value);
  const options: Intl.NumberFormatOptions = {
    style: 'currency',
    currency,
    notation: compact && abs >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: compact && abs >= 10000 ? 1 : decimals ? 2 : 0,
    minimumFractionDigits: decimals ? 2 : 0,
  };
  // Spanish suppresses grouping for 4-digit numbers by default; force it so
  // "9.400 €" never sits next to "12.800 €".
  (options as { useGrouping?: string }).useGrouping = 'always';
  const formatted = new Intl.NumberFormat(locale, options).format(abs);
  const prefix = value < 0 ? '−' : sign ? '+' : '';
  return `${prefix}${formatted}`;
}

/** Drops the currency mark, for inputs and tight layouts. */
export function formatNumber(value: number, locale = 'es-ES', decimals = 2) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Compact, currency-free axis label: "146,5 mil", "1,2 M", "950". */
export function formatAxisNumber(value: number, locale = 'es-ES') {
  if (maskAmounts) return '•••';
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatPercent(value: number, decimals = 1) {
  return `${new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)}%`;
}

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const DAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export function parseDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function toISO(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function monthKey(iso: string) {
  return iso.slice(0, 7);
}

export function monthKeyOf(date: Date) {
  return toISO(date).slice(0, 7);
}

export function monthLabel(key: string, style: 'short' | 'long' = 'short') {
  const [y, m] = key.split('-').map(Number);
  const name = style === 'short' ? MONTHS_SHORT[(m ?? 1) - 1] : MONTHS_LONG[(m ?? 1) - 1];
  return style === 'short' ? name : `${name} de ${y}`;
}

export function monthLabelWithYear(key: string) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS_SHORT[(m ?? 1) - 1]} ${`${y}`.slice(2)}`;
}

export function formatDate(iso: string, style: 'short' | 'medium' | 'long' = 'medium') {
  const date = parseDate(iso);
  const day = date.getDate();
  const month = MONTHS_SHORT[date.getMonth()];
  if (style === 'short') return `${day} ${month}`;
  if (style === 'long') return `${DAYS_SHORT[date.getDay()]}, ${day} de ${MONTHS_LONG[date.getMonth()]} de ${date.getFullYear()}`;
  return `${day} ${month} ${date.getFullYear()}`;
}

export function relativeDay(iso: string) {
  const today = new Date();
  const todayISO = toISO(today);
  if (iso === todayISO) return 'Hoy';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (iso === toISO(yesterday)) return 'Ayer';
  return formatDate(iso, 'short');
}

export function daysInMonth(year: number, monthIndex: number) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function addMonths(key: string, delta: number) {
  const [y, m] = key.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return monthKeyOf(date);
}

/** Inclusive [start, end] ISO range for a month key. */
export function monthRange(key: string): [string, string] {
  const [y, m] = key.split('-').map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 0);
  return [toISO(start), toISO(end)];
}

export function elapsedFractionOfMonth(key: string) {
  const now = new Date();
  const nowKey = monthKeyOf(now);
  if (key < nowKey) return 1;
  if (key > nowKey) return 0;
  const total = daysInMonth(now.getFullYear(), now.getMonth());
  return now.getDate() / total;
}
