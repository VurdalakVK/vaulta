import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'accent';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-surface-hover text-fg-muted border-line',
    positive: 'bg-positive-soft text-positive border-positive/20',
    negative: 'bg-negative-soft text-negative border-negative/20',
    warning: 'bg-warning-soft text-warning border-warning/25',
    accent: 'bg-accent-soft text-accent border-accent/25',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Progress({
  value,
  tone = 'accent',
  color,
  className,
  height = 'h-1.5',
  trackClassName,
}: {
  value: number;
  tone?: 'accent' | 'positive' | 'negative' | 'warning' | 'custom';
  color?: string;
  className?: string;
  height?: string;
  trackClassName?: string;
}) {
  const tones = {
    accent: 'bg-accent',
    positive: 'bg-positive',
    negative: 'bg-negative',
    warning: 'bg-warning',
    custom: 'bg-fg',
  };
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-surface-active', height, trackClassName)}>
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-500 ease-out',
          !color && tones[tone],
          className,
        )}
        style={{ width: `${Math.min(100, Math.max(0, value))}%`, backgroundColor: color }}
      />
    </div>
  );
}

export function CategoryDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: color }}
    />
  );
}

export function Avatar({ label, color, className }: { label: string; color?: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold',
        className,
      )}
      style={
        color
          ? { backgroundColor: `${color}1f`, borderColor: `${color}33`, color }
          : undefined
      }
    >
      {label}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border border-line bg-surface-2 px-1 font-sans text-[10px] font-medium text-fg-subtle">
      {children}
    </kbd>
  );
}
