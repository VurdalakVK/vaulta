import type { Category, Rule, Transaction, TransactionType } from './types';
import { toISO } from './format';

export interface ParsedCsv {
  delimiter: string;
  headers: string[];
  rows: string[][];
}

export type AmountMode = 'single' | 'split';

export interface CsvMapping {
  dateCol: number;
  descriptionCol: number;
  merchantCol: number; // -1 si no hay
  amountMode: AmountMode;
  amountCol: number;
  debitCol: number;
  creditCol: number;
  categoryCol: number; // -1 si no hay
}

export interface CsvPreviewRow {
  rowIndex: number;
  date: string;
  description: string;
  merchant: string;
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  isDuplicate: boolean;
  valid: boolean;
  error?: string;
}

function detectDelimiter(sampleLine: string): string {
  const candidates = [';', ',', '\t'];
  let best = ',';
  let bestCount = 0;
  for (const sep of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < sampleLine.length; i += 1) {
      const ch = sampleLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === sep) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = sep;
    }
  }
  return best;
}

function parseLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseCsvText(raw: string): ParsedCsv {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { delimiter: ',', headers: [], rows: [] };

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseLine(lines[0], delimiter).map((h, i) => h || `Columna ${i + 1}`);
  const rows = lines.slice(1).map((line) => parseLine(line, delimiter));
  return { delimiter, headers, rows };
}

export function autoDetectMapping(headers: string[]): CsvMapping {
  const norm = headers.map((h) =>
    h
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, ''),
  );
  const find = (patterns: RegExp[]) =>
    norm.findIndex((h) => patterns.some((re) => re.test(h)));

  const dateCol = Math.max(0, find([/fecha/, /date/, /dia/, /f\.?\s*operacion/]));
  const descriptionCol = Math.max(
    0,
    find([/descrip/, /concepto/, /detalle/, /movimiento/, /memo/, /narrative/]),
  );
  const merchantCol = find([/comercio/, /merchant/, /establecimiento/, /beneficiario/]);
  const debitCol = find([/cargo/, /debito/, /gasto/, /retiro/, /egreso/, /debit/, /salida/]);
  const creditCol = find([/abono/, /credito/, /ingreso/, /deposito/, /credit/, /entrada/]);
  const amountCol = find([/importe/, /monto/, /cantidad/, /amount/, /valor/, /total/]);
  const categoryCol = find([/categ/]);

  const useSplit = debitCol !== -1 && creditCol !== -1 && debitCol !== creditCol;
  return {
    dateCol,
    descriptionCol: descriptionCol === dateCol && headers.length > 1 ? 1 : descriptionCol,
    merchantCol,
    amountMode: useSplit ? 'split' : 'single',
    amountCol: amountCol !== -1 ? amountCol : Math.min(2, Math.max(0, headers.length - 1)),
    debitCol: debitCol !== -1 ? debitCol : 0,
    creditCol: creditCol !== -1 ? creditCol : Math.min(1, Math.max(0, headers.length - 1)),
    categoryCol,
  };
}

export function parseDateFlexible(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // yyyy-mm-dd or yyyy/mm/dd
  let match = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    const [, y, m, d] = match;
    const dt = new Date(Number(y), Number(m) - 1, Number(d));
    if (dt.getFullYear() === Number(y) && dt.getMonth() === Number(m) - 1 && dt.getDate() === Number(d)) {
      return toISO(dt);
    }
  }

  // dd/mm/yyyy or dd-mm-yyyy or dd/mm/yy
  match = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (match) {
    const [, dRaw, mRaw, yRaw] = match;
    const y = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
    const m = Number(mRaw);
    const d = Number(dRaw);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return toISO(dt);
    }
  }

  return null;
}

export function parseNumberFlexible(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-') || s.startsWith('−')) {
    negative = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // El último separador suele ser el decimal
    if (lastComma > lastDot) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const decimals = s.length - lastComma - 1;
    s = decimals === 3 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot > -1) {
    const dots = (s.match(/\./g) ?? []).length;
    if (dots > 1) s = s.replace(/\./g, '');
  }

  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  return negative ? -Math.abs(num) : num;
}

function matchRuleCategory(rules: Rule[], description: string, merchant: string): string | null {
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const haystack = (rule.field === 'merchant' ? merchant : description).toLowerCase();
    const needle = rule.pattern.toLowerCase();
    if (!needle) continue;
    const hit =
      rule.match === 'equals'
        ? haystack === needle
        : rule.match === 'startsWith'
          ? haystack.startsWith(needle)
          : haystack.includes(needle);
    if (hit) return rule.categoryId;
  }
  return null;
}

export function previewCsvRows(params: {
  rows: string[][];
  mapping: CsvMapping;
  invertSign: boolean;
  accountId: string;
  existingTransactions: Transaction[];
  rules: Rule[];
  categories: Category[];
  applyRules: boolean;
}): CsvPreviewRow[] {
  const {
    rows,
    mapping,
    invertSign,
    accountId,
    existingTransactions,
    rules,
    categories,
    applyRules,
  } = params;

  const categoryByName = new Map(
    categories.map((c) => [c.name.trim().toLowerCase(), c]),
  );

  // Huella para detectar duplicados ya existentes en la cuenta
  const existingKeys = new Set<string>();
  for (const tx of existingTransactions) {
    if (tx.accountId !== accountId) continue;
    existingKeys.add(`${tx.date}|${tx.type}|${Math.round(tx.amount * 100)}`);
  }

  return rows.map((row, rowIndex) => {
    const rawDate = row[mapping.dateCol] ?? '';
    const date = parseDateFlexible(rawDate);
    const description = (row[mapping.descriptionCol] ?? '').trim();
    const merchant =
      mapping.merchantCol >= 0
        ? (row[mapping.merchantCol] ?? '').trim() || description
        : description;

    let signedAmount: number | null = null;
    if (mapping.amountMode === 'single') {
      const val = parseNumberFlexible(row[mapping.amountCol] ?? '');
      if (val !== null) signedAmount = invertSign ? -val : val;
    } else {
      const debit = Math.abs(parseNumberFlexible(row[mapping.debitCol] ?? '') ?? 0);
      const credit = Math.abs(parseNumberFlexible(row[mapping.creditCol] ?? '') ?? 0);
      if (debit > 0) signedAmount = invertSign ? debit : -debit;
      else if (credit > 0) signedAmount = invertSign ? -credit : credit;
    }

    if (!date) {
      return {
        rowIndex,
        date: rawDate,
        description: description || '—',
        merchant: merchant || '—',
        type: 'expense',
        amount: 0,
        categoryId: null,
        isDuplicate: false,
        valid: false,
        error: 'Fecha inválida',
      };
    }
    if (!description) {
      return {
        rowIndex,
        date,
        description: '—',
        merchant: '—',
        type: 'expense',
        amount: 0,
        categoryId: null,
        isDuplicate: false,
        valid: false,
        error: 'Sin descripción',
      };
    }
    if (signedAmount === null || Math.abs(signedAmount) < 0.005) {
      return {
        rowIndex,
        date,
        description,
        merchant,
        type: 'expense',
        amount: 0,
        categoryId: null,
        isDuplicate: false,
        valid: false,
        error: 'Importe inválido o cero',
      };
    }

    const type: TransactionType = signedAmount >= 0 ? 'income' : 'expense';
    const amount = Math.round(Math.abs(signedAmount) * 100) / 100;

    let categoryId: string | null = null;
    if (mapping.categoryCol >= 0) {
      const rawCat = (row[mapping.categoryCol] ?? '').trim().toLowerCase();
      const matched = categoryByName.get(rawCat);
      if (matched && matched.kind === (type === 'income' ? 'income' : 'expense')) {
        categoryId = matched.id;
      }
    }
    if (!categoryId && applyRules) {
      categoryId = matchRuleCategory(rules, description, merchant);
    }

    const fingerprint = `${date}|${type}|${Math.round(amount * 100)}`;
    const isDuplicate = existingKeys.has(fingerprint);

    return {
      rowIndex,
      date,
      description,
      merchant,
      type,
      amount,
      categoryId,
      isDuplicate,
      valid: true,
    };
  });
}
