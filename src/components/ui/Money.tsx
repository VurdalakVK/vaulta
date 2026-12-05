import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/format';
import { useStore } from '@/lib/store';
export function useMoney() {
  const { state } = useStore();
  const { currency, locale, privacyMode } = state.settings;
  return {
    currency,
    locale,
    privacy: privacyMode,
    format: (value: number, opts: { compact?: boolean; decimals?: boolean; sign?: boolean } = {}) =>
      formatMoney(value, { currency, locale, ...opts }),
  };
}

export function Money({
  value,
  className,
  decimals = false,
  compact = false,
  sign = false,
  muted,
}: {
  value: number;
  className?: string;
  decimals?: boolean;
  compact?: boolean;
  sign?: boolean;
  muted?: boolean;
}) {
  const { format, privacy } = useMoney();
  const text = format(value, { compact, decimals, sign });
  return (
    <span
      className={cn('tabular', muted && 'text-fg-muted', className)}
      aria-label={privacy ? 'Importe oculto' : text}
    >
      {text}
    </span>
  );
}

export function Delta({
  value,
  suffix,
  className,
  showIcon = true,
  inverse = false,
}: {
  value: number;
  suffix?: string;
  className?: string;
  showIcon?: boolean;
  inverse?: boolean;
}) {
  const positive = inverse ? value < 0 : value > 0;
  const neutral = Math.abs(value) < 0.005;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-[12px] font-medium tabular',
        neutral ? 'text-fg-subtle' : positive ? 'text-positive' : 'text-negative',
        className,
      )}
    >
      {showIcon && !neutral ? (
        <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {positive ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
        </svg>
      ) : null}
      <Money value={Math.abs(value)} />
      {suffix ? <span className="text-fg-subtle">{suffix}</span> : null}
    </span>
  );
}
