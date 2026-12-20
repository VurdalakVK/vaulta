import { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CashflowPoint, NetWorthPoint } from '@/lib/analytics';
import type { MsiProjectionMonth } from '@/lib/msi';
import type { LiquidityPoint } from '@/lib/liquidity';
import { formatAxisNumber, formatDate, formatMoney, formatPercent, monthLabelWithYear } from '@/lib/format';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/utils';

function useCurrencyFormat() {
  const { state } = useStore();
  const { currency, locale } = state.settings;
  return (value: number, compact = true) =>
    formatMoney(value, { currency, locale, compact, decimals: !compact });
}

function useAxisFormat() {
  const { state } = useStore();
  const { locale } = state.settings;
  return (value: number) => formatAxisNumber(value, locale);
}

/** Round tick positions so the labels read as clean numbers. */
function niceScale(min: number, max: number, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    const base = Number.isFinite(min) ? min : 0;
    return { domain: [base - 1, base + 1] as [number, number], ticks: [base - 1, base, base + 1] };
  }
  const span = max - min;
  const rawStep = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const multiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = multiplier * magnitude;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = lo; value <= hi + step / 2; value += step) {
    ticks.push(Math.round(value * 100) / 100);
  }
  return { domain: [lo, hi] as [number, number], ticks };
}

const axisStyle = {
  fontSize: 10.5,
  fill: 'var(--fg-subtle)',
  fontFamily: 'Inter, sans-serif',
} as const;

function TooltipShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none rounded-xl border border-line bg-surface px-3 py-2 shadow-pop">
      {children}
    </div>
  );
}

function TooltipRow({
  label,
  value,
  color,
  muted,
}: {
  label: string;
  value: string;
  color?: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="flex items-center gap-1.5 text-[11.5px] text-fg-subtle">
        {color ? (
          <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} />
        ) : null}
        {label}
      </span>
      <span className={cn('text-[12px] font-medium tabular', muted ? 'text-fg-muted' : 'text-fg')}>
        {value}
      </span>
    </div>
  );
}

const RANGES = [
  { value: '30', label: '1M' },
  { value: '90', label: '3M' },
  { value: '180', label: '6M' },
  { value: '365', label: '1A' },
  { value: 'all', label: 'Todo' },
] as const;

export function NetWorthChart({ points }: { points: NetWorthPoint[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]['value']>('180');
  const gradientId = useId();
  const format = useCurrencyFormat();
  const axis = useAxisFormat();

  const data = useMemo(() => {
    if (range === 'all') return points;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - Number(range));
    const iso = cutoff.toISOString().slice(0, 10);
    const filtered = points.filter((point) => point.date >= iso);
    return filtered.length > 1 ? filtered : points.slice(-2);
  }, [points, range]);

  const first = data[0]?.value ?? 0;
  const last = data[data.length - 1]?.value ?? 0;
  const delta = last - first;
  const deltaPct = first !== 0 ? (delta / Math.abs(first)) * 100 : 0;
  const up = delta >= 0;

  const tickIndices = useMemo(() => {
    if (data.length === 0) return new Set<number>();
    const step = Math.max(1, Math.floor(data.length / 6));
    const set = new Set<number>();
    for (let i = 0; i < data.length; i += step) set.add(i);
    set.add(data.length - 1);
    return set;
  }, [data.length]);

  const scale = useMemo(() => {
    if (data.length === 0) return niceScale(0, 1);
    const values = data.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = (max - min) * 0.12 || Math.abs(max) * 0.05 || 1;
    return niceScale(min - pad, max + pad);
  }, [data]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-4">
        <div>
          <p className="text-[11.5px] font-medium tracking-[0.03em] text-fg-subtle uppercase">
            Patrimonio neto
          </p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="text-[28px] leading-none font-semibold tracking-[-0.03em] text-fg tabular">
              {format(last, false)}
            </span>
            <span
              className={cn(
                'flex items-center gap-1 text-[12.5px] font-medium tabular',
                up ? 'text-positive' : 'text-negative',
              )}
            >
              <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                {up ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
              </svg>
              {format(Math.abs(delta), true)}
              <span className="text-fg-subtle">({formatPercent(deltaPct, 1)})</span>
            </span>
          </div>
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5">
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setRange(option.value)}
              className={cn(
                'rounded-[7px] px-2 py-1 text-[11.5px] font-medium transition-colors',
                range === option.value
                  ? 'bg-surface text-fg shadow-sm ring-1 ring-line'
                  : 'text-fg-subtle hover:text-fg',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="h-52 w-full px-1 pt-3">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 12, bottom: 4, left: 4 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 4"
              stroke="var(--chart-grid)"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tickLine={false}
              axisLine={false}
              tick={axisStyle}
              minTickGap={40}
              tickFormatter={(value: string) => monthLabelWithYear(value.slice(0, 7))}
              interval="preserveStartEnd"
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={axisStyle}
              width={46}
              tickFormatter={(value: number) => axis(value)}
              domain={scale.domain}
              ticks={scale.ticks}
              interval={0}
            />
            <Tooltip
              cursor={{ stroke: 'var(--line-strong)', strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0].payload as NetWorthPoint;
                return (
                  <TooltipShell>
                    <p className="mb-1 text-[11px] text-fg-subtle">
                      {new Date(`${point.date}T00:00:00`).toLocaleDateString('es-ES', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                    <TooltipRow label="Patrimonio" value={format(point.value, false)} color="var(--accent)" />
                    <TooltipRow label="Activos" value={format(point.assets, false)} muted />
                    <TooltipRow label="Deudas" value={format(-point.debts, false)} muted />
                  </TooltipShell>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--accent)"
              strokeWidth={2}
              isAnimationActive={false}
              fill={`url(#${gradientId})`}
              activeDot={{ r: 3.5, fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 }}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">
        {Array.from(tickIndices).length} puntos mostrados
      </div>
    </div>
  );
}

export function CashflowChart({
  data,
  height = 200,
}: {
  data: CashflowPoint[];
  height?: number;
}) {
  const format = useCurrencyFormat();
  const axis = useAxisFormat();
  return (
    <div style={{ height }} className="w-full px-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }} barGap={2}>
          <CartesianGrid strokeDasharray="3 4" stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            tickFormatter={(value: string) => monthLabelWithYear(value)}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            width={48}
            tickFormatter={(value: number) => axis(value)}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-hover)', radius: 6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as CashflowPoint;
              return (
                <TooltipShell>
                  <p className="mb-1 text-[11px] text-fg-subtle">{monthLabelWithYear(point.month)}</p>
                  <TooltipRow label="Ingresos" value={format(point.income, false)} color="var(--positive)" />
                  <TooltipRow label="Gastos" value={format(point.expense, false)} color="var(--negative)" />
                  <TooltipRow label="Ahorro" value={format(point.net, false)} muted />
                  <TooltipRow label="Tasa de ahorro" value={formatPercent(point.savingsRate, 0)} muted />
                </TooltipShell>
              );
            }}
          />
          <Bar dataKey="income" fill="var(--positive)" radius={[4, 4, 0, 0]} maxBarSize={18} opacity={0.9} isAnimationActive={false} />
          <Bar dataKey="expense" fill="var(--negative)" radius={[4, 4, 0, 0]} maxBarSize={18} opacity={0.85} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonut({
  data,
  height = 190,
  total,
}: {
  data: Array<{ name: string; value: number; color: string }>;
  height?: number;
  total: number;
}) {
  const format = useCurrencyFormat();
  return (
    <div style={{ height }} className="relative w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius="62%"
            outerRadius="92%"
            paddingAngle={2}
            stroke="var(--surface)"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const item = payload[0];
              return (
                <TooltipShell>
                  <TooltipRow
                    label={String(item.name)}
                    value={format(Number(item.value), false)}
                    color={item.payload?.color as string}
                  />
                </TooltipShell>
              );
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Gasto total</span>
        <span className="mt-0.5 text-[15px] font-semibold tracking-[-0.02em] text-fg tabular">
          {format(total, false)}
        </span>
      </div>
    </div>
  );
}

export function TrendLine({
  data,
  color = 'var(--accent)',
  height = 64,
}: {
  data: Array<{ month: string; total: number }>;
  color?: string;
  height?: number;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 2, bottom: 0, left: 2 }}>
          <Line
            type="monotone"
            dataKey="total"
            stroke={color}
            strokeWidth={1.75}
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Sparkline({
  values,
  color = 'var(--accent)',
  className,
  height = 30,
}: {
  values: number[];
  color?: string;
  className?: string;
  height?: number;
}) {
  const { path, area } = useMemo(() => {
    if (values.length < 2) return { path: '', area: '' };
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const width = 100;
    const points = values.map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 4) - 2;
      return [x, y] as const;
    });
    const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
    const fill = `${line} L${width},${height} L0,${height} Z`;
    return { path: line, area: fill };
  }, [values, height]);

  if (!path) return <div style={{ height }} />;

  const id = `spark-${Math.abs(values[0] * 1000 + values.length)}`;

  return (
    <svg
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      className={cn('w-full', className)}
      style={{ height }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DailyBars({
  data,
  height = 150,
}: {
  data: Array<{ day: number; total: number }>;
  height?: number;
}) {
  const format = useCurrencyFormat();
  const axis = useAxisFormat();
  return (
    <div style={{ height }} className="w-full px-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 4" stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            interval={4}
            minTickGap={8}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            width={46}
            tickFormatter={(value: number) => axis(value)}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-hover)', radius: 4 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as { day: number; total: number };
              return (
                <TooltipShell>
                  <TooltipRow label={`Día ${point.day}`} value={format(point.total, false)} color="var(--accent)" />
                </TooltipShell>
              );
            }}
          />
          <Bar dataKey="total" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={14} opacity={0.85} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WeekdayBars({
  data,
  height = 140,
}: {
  data: Array<{ day: number; total: number }>;
  height?: number;
}) {
  const format = useCurrencyFormat();
  const axis = useAxisFormat();
  const labels = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const mapped = data.map((item) => ({ ...item, label: labels[item.day] }));
  return (
    <div style={{ height }} className="w-full px-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={mapped} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 4" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            width={46}
            tickFormatter={(value: number) => axis(value)}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-hover)', radius: 4 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as { label: string; total: number };
              return (
                <TooltipShell>
                  <TooltipRow label={point.label} value={format(point.total, false)} color="var(--accent)" />
                </TooltipShell>
              );
            }}
          />
          <Bar dataKey="total" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={30} opacity={0.85} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HorizontalBars({
  data,
  format,
}: {
  data: Array<{ label: string; value: number; color: string }>;
  format: (value: number) => string;
}) {
  const max = Math.max(...data.map((item) => item.value), 1);
  return (
    <div className="space-y-2.5">
      {data.map((item) => (
        <div key={item.label} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className="truncate text-[12.5px] text-fg-muted">{item.label}</span>
            <span className="shrink-0 text-[12px] font-medium text-fg tabular">{format(item.value)}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${(item.value / max) * 100}%`, backgroundColor: item.color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MsiProjectionChart({
  data,
  height = 204,
}: {
  data: MsiProjectionMonth[];
  height?: number;
}) {
  const format = useCurrencyFormat();
  const axis = useAxisFormat();
  return (
    <div style={{ height }} className="w-full px-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
          <CartesianGrid strokeDasharray="3 4" stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            tickFormatter={(value: string) => monthLabelWithYear(value)}
            interval="preserveStartEnd"
            minTickGap={14}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            width={48}
            tickFormatter={(value: number) => axis(value)}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-hover)', radius: 6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as MsiProjectionMonth;
              const visibleItems = point.items.slice(0, 4);
              const extra = point.items.length - visibleItems.length;
              const simulated = point.simulated ?? 0;
              return (
                <TooltipShell>
                  <p className="mb-1 text-[11px] font-medium text-fg-subtle">
                    {monthLabelWithYear(point.month)} · {point.count}{' '}
                    {point.count === 1 ? 'cuota' : 'cuotas'}
                  </p>
                  <TooltipRow label="Actual" value={format(point.total, false)} color="var(--accent)" />
                  {simulated > 0 ? (
                    <>
                      <TooltipRow label="Simulada" value={format(simulated, false)} color="var(--warning)" />
                      <TooltipRow label="Total proyectado" value={format(point.total + simulated, false)} />
                    </>
                  ) : null}
                  {visibleItems.length > 0 ? (
                    <div className="mt-1 border-t border-line/70 pt-1">
                      {visibleItems.map((item) => (
                        <TooltipRow
                          key={`${item.txId}:${item.index}`}
                          label={`${item.description} (${item.index}/${item.total})`}
                          value={format(item.amount, false)}
                          color={item.accountColor}
                          muted
                        />
                      ))}
                      {extra > 0 ? (
                        <p className="pt-0.5 text-[10.5px] text-fg-subtle">+{extra} más</p>
                      ) : null}
                    </div>
                  ) : null}
                </TooltipShell>
              );
            }}
          />
          <Bar
            dataKey="total"
            stackId="msi"
            fill="var(--accent)"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            opacity={0.88}
            isAnimationActive={false}
          />
          <Bar
            dataKey="simulated"
            stackId="msi"
            fill="var(--warning)"
            radius={[4, 4, 0, 0]}
            maxBarSize={26}
            opacity={0.85}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LiquidityChart({
  data,
  height = 210,
}: {
  data: LiquidityPoint[];
  height?: number;
}) {
  const format = useCurrencyFormat();
  const axis = useAxisFormat();
  const gradientId = useId();
  const hasNegative = data.some((p) => p.balance < 0);

  return (
    <div style={{ height }} className="w-full px-1">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--positive)" stopOpacity={0.26} />
              <stop offset="100%" stopColor="var(--positive)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 4" stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            minTickGap={34}
            tickFormatter={(value: string) => formatDate(value, 'short')}
            interval="preserveStartEnd"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisStyle}
            width={48}
            tickFormatter={(value: number) => axis(value)}
          />
          {hasNegative ? (
            <ReferenceLine y={0} stroke="var(--negative)" strokeDasharray="3 3" strokeOpacity={0.65} />
          ) : null}
          <Tooltip
            cursor={{ stroke: 'var(--line-strong)', strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as LiquidityPoint;
              return (
                <TooltipShell>
                  <p className="mb-1 text-[11px] font-medium text-fg-subtle">
                    {formatDate(point.date, 'long')}
                  </p>
                  <TooltipRow
                    label="Saldo proyectado"
                    value={format(point.balance, false)}
                    color={point.balance < 0 ? 'var(--negative)' : 'var(--positive)'}
                  />
                  {point.events.length > 0 ? (
                    <div className="mt-1 border-t border-line/70 pt-1">
                      {point.events.slice(0, 4).map((ev) => (
                        <TooltipRow
                          key={ev.id}
                          label={ev.label}
                          value={format(ev.delta, false)}
                          color={ev.delta >= 0 ? 'var(--positive)' : 'var(--negative)'}
                          muted
                        />
                      ))}
                      {point.events.length > 4 ? (
                        <p className="pt-0.5 text-[10.5px] text-fg-subtle">
                          +{point.events.length - 4} más
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </TooltipShell>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="balance"
            stroke="var(--positive)"
            strokeWidth={2}
            isAnimationActive={false}
            fill={`url(#${gradientId})`}
            activeDot={{ r: 3.5, fill: 'var(--positive)', stroke: 'var(--surface)', strokeWidth: 2 }}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
