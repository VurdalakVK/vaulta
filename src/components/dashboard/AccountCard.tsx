import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Account } from '@/lib/types';
import { useStore } from '@/lib/store';
import { accountTypeMeta } from '@/lib/accountMeta';
import { cardSummary } from '@/lib/statement';
import { formatDate } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Progress } from '@/components/ui/Primitives';
import { Sparkline } from '@/components/charts/Charts';
import { cn } from '@/lib/utils';
import type { NetWorthPoint } from '@/lib/analytics';

export function AccountCard({
  account,
  series,
  compact = false,
}: {
  account: Account;
  series: NetWorthPoint[];
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const { state, balances } = useStore();
  const meta = accountTypeMeta[account.type];
  const balance = balances[account.id] ?? 0;

  const { values, delta } = useMemo(() => {
    const points = series
      .filter((point) => point.byAccount[account.id] !== undefined)
      .map((point) => ({ date: point.date, value: point.byAccount[account.id] }));
    const recent = points.slice(-60);
    const vals = (recent.length > 2 ? recent : points).map((point) => point.value);
    const first = vals[0] ?? 0;
    const last = vals[vals.length - 1] ?? 0;
    return {
      values: vals,
      delta: Math.round((last - first) * 100) / 100,
    };
  }, [series, account.id]);

  const hasDelta = Math.abs(delta) >= 0.5;

  const usage =
    account.type === 'credit_card' && account.creditLimit
      ? Math.min(100, (Math.abs(Math.min(0, balance)) / account.creditLimit) * 100)
      : null;

  const card = account.cycle && account.type === 'credit_card' ? cardSummary(state, account) : null;

  return (
    <button
      type="button"
      onClick={() => navigate('/cuentas')}
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition-all hover:border-line-strong hover:shadow-pop',
      )}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-60"
        style={{ background: `linear-gradient(90deg, transparent, ${account.color}, transparent)` }}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border"
            style={{
              backgroundColor: `${account.color}16`,
              borderColor: `${account.color}2e`,
              color: account.color,
            }}
          >
            <Icon name={meta.icon} className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">{account.name}</p>
            <p className="truncate text-[11px] text-fg-subtle">
              {account.institution} · {meta.label}
            </p>
          </div>
        </div>
        <Icon
          name="ChevronRight"
          className="mt-1 size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100"
        />
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p
            className={cn(
              'text-[19px] leading-none font-semibold tracking-[-0.02em] tabular',
              balance < 0 ? 'text-fg' : 'text-fg',
            )}
          >
            <Money value={balance} decimals={Math.abs(balance) < 1000} />
          </p>
          <p
            className={cn(
              'mt-1 flex items-center gap-1 text-[11px] font-medium tabular',
              !hasDelta ? 'text-fg-subtle' : delta > 0 ? 'text-positive' : 'text-negative',
            )}
          >
            {hasDelta ? (
              <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                {delta > 0 ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
              </svg>
            ) : null}
            {hasDelta ? (
              <>
                <Money value={Math.abs(delta)} compact />
                <span className="font-normal text-fg-subtle">últimos 60 días</span>
              </>
            ) : (
              <span className="font-normal">Sin cambios en 60 días</span>
            )}
          </p>
        </div>
        {!compact && values.length > 1 ? (
          <div className="w-20 shrink-0">
            <Sparkline values={values} color={account.color} height={26} />
          </div>
        ) : null}
      </div>

      {card ? (
        <div
          className={cn(
            'mt-3 rounded-lg border px-2.5 py-2',
            card.payable > 0 ? 'border-accent/30 bg-accent-soft/50' : 'border-line bg-surface-2/60',
          )}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] font-medium tracking-[0.04em] text-fg-subtle uppercase">
              A pagar
            </span>
            <span className="text-[14px] leading-none font-semibold text-fg tabular">
              <Money value={card.payable} decimals />
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2 text-[10.5px] text-fg-subtle">
            <span>
              {card.dueDate ? `vence ${formatDate(card.dueDate, 'short')}` : 'sin cortes'}
            </span>
            <span className="tabular">
              en curso <Money value={card.inProgress} />
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <Progress
              value={usage ?? 0}
              tone={(usage ?? 0) > 70 ? 'negative' : (usage ?? 0) > 40 ? 'warning' : 'positive'}
              height="h-1"
            />
            <span className="shrink-0 text-[10px] text-fg-subtle tabular">
              {Math.round(usage ?? 0)}%
            </span>
          </div>
        </div>
      ) : usage !== null ? (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[10.5px] text-fg-subtle">
            <span>Crédito usado</span>
            <span className="tabular">{Math.round(usage)}% de <Money value={account.creditLimit ?? 0} compact /></span>
          </div>
          <Progress
            value={usage}
            tone={usage > 70 ? 'negative' : usage > 40 ? 'warning' : 'positive'}
            height="h-1"
          />
        </div>
      ) : null}
    </button>
  );
}
