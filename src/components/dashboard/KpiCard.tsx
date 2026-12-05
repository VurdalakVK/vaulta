import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { Sparkline } from '@/components/charts/Charts';

export function KpiCard({
  label,
  value,
  delta,
  deltaLabel = 'vs mes anterior',
  deltaUnit = 'percent',
  icon,
  spark,
  color = 'var(--accent)',
  inverse = false,
  footer,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: number;
  deltaLabel?: string;
  deltaUnit?: 'percent' | 'points';
  icon: string;
  spark?: number[];
  color?: string;
  inverse?: boolean;
  footer?: ReactNode;
  className?: string;
}) {
  const neutral = delta === undefined || Math.abs(delta) < 0.05;
  const good = delta === undefined ? false : inverse ? delta < 0 : delta > 0;
  const trendColor = neutral ? 'var(--fg-subtle)' : good ? 'var(--positive)' : 'var(--negative)';
  const unit = deltaUnit === 'points' ? ' pts' : '%';
  const magnitude = delta === undefined ? '' : `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(Math.abs(delta))}${unit}`;

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-card',
        className,
      )}
    >
      <div
        className="pointer-events-none absolute -top-16 -right-10 size-32 rounded-full opacity-[0.07] blur-2xl"
        style={{ backgroundColor: color }}
      />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-medium tracking-[0.03em] text-fg-subtle uppercase sm:text-[11px] sm:tracking-[0.04em]">
          {label}
        </span>
        <span
          className="flex size-6 items-center justify-center rounded-md border"
          style={{ backgroundColor: `${color}14`, borderColor: `${color}26`, color }}
        >
          <Icon name={icon} className="size-3.5" />
        </span>
      </div>
      <div className="mt-2 text-[21px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
        {value}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px]">
        {delta !== undefined ? (
          <>
            <span
              className="inline-flex items-center gap-0.5 font-medium tabular"
              style={{ color: trendColor }}
            >
              {!neutral ? (
                <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  {(delta ?? 0) > 0 ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
                </svg>
              ) : null}
              {magnitude}
            </span>
            <span className="truncate text-fg-subtle">{deltaLabel}</span>
          </>
        ) : (
          <span className="truncate text-fg-subtle">{deltaLabel}</span>
        )}
      </div>
      {spark && spark.length > 1 ? (
        <div className="mt-3 -mb-1">
          <Sparkline values={spark} color={color} height={26} />
        </div>
      ) : null}
      {footer}
    </div>
  );
}
