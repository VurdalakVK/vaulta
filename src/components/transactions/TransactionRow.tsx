import type { Transaction } from '@/lib/types';
import { useLookups } from '@/lib/store';
import { Money } from '@/components/ui/Money';
import { Icon } from '@/components/ui/Icon';
import { relativeDay } from '@/lib/format';
import { cn } from '@/lib/utils';

export function CategoryChip({
  categoryId,
  className,
}: {
  categoryId: string | null;
  className?: string;
}) {
  const { categories } = useLookups();
  const category = categoryId ? categories.get(categoryId) : null;
  if (!category) {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-[11.5px] text-fg-subtle', className)}>
        <span className="size-2 rounded-full bg-line-strong" />
        Sin categoría
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[11.5px] text-fg-muted', className)}>
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
      {category.name}
    </span>
  );
}

export function TransactionRow({
  tx,
  showAccount = true,
  onClick,
  selected,
  onToggleSelect,
  className,
}: {
  tx: Transaction;
  showAccount?: boolean;
  onClick?: () => void;
  selected?: boolean;
  onToggleSelect?: () => void;
  className?: string;
}) {
  const { accounts, categories } = useLookups();
  const category = tx.categoryId ? categories.get(tx.categoryId) : null;
  const account = accounts.get(tx.accountId);
  const targetAccount = tx.transferAccountId ? accounts.get(tx.transferAccountId) : null;
  const color = tx.type === 'transfer' ? '#8b8f9a' : category?.color ?? '#8b8f9a';

  const amountTone =
    tx.type === 'income' ? 'text-positive' : tx.type === 'transfer' ? 'text-fg-muted' : 'text-fg';
  const prefix = tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '';

  return (
    <div
      className={cn(
        'group flex items-center gap-3 px-4 py-2.5 transition-colors',
        onClick && 'cursor-pointer hover:bg-surface-hover',
        selected && 'bg-accent-soft/60',
        className,
      )}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {onToggleSelect ? (
        <input
          type="checkbox"
          checked={!!selected}
          onChange={onToggleSelect}
          onClick={(event) => event.stopPropagation()}
          aria-label={`Seleccionar ${tx.description}`}
          className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
        />
      ) : null}

      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border"
        style={{
          backgroundColor: `${color}17`,
          borderColor: `${color}2b`,
          color,
        }}
      >
        <Icon
          name={tx.type === 'transfer' ? 'ArrowLeftRight' : category?.icon ?? 'Tag'}
          className="size-3.5"
        />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-fg">{tx.description}</p>
        <p className="flex items-center gap-1.5 truncate text-[11.5px] text-fg-subtle">
          {showAccount && account ? <span className="truncate">{account.name}</span> : null}
          {showAccount && account ? <span className="text-fg-subtle/60">·</span> : null}
          {tx.type === 'transfer' ? (
            <span className="shrink-0 truncate">
              {targetAccount ? `Transferencia a ${targetAccount.name}` : 'Transferencia'}
            </span>
          ) : tx.splits && tx.splits.length > 0 ? (
            <span className="shrink-0">
              Dividido ({tx.splits.length} categorías)
            </span>
          ) : (
            <span className="shrink-0">
              {category ? (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: category.color }} />
                  {category.name}
                </span>
              ) : (
                'Sin categoría'
              )}
            </span>
          )}
          {tx.excluded ? (
            <span className="shrink-0 rounded border border-line px-1 text-[9.5px] tracking-wide uppercase">
              excluido
            </span>
          ) : null}
          {tx.financing && tx.financing.months > 1 ? (
            <span className="shrink-0 rounded border border-accent/30 bg-accent-soft px-1 text-[9.5px] font-medium tracking-wide text-accent uppercase">
              {tx.financing.months}× sin intereses
            </span>
          ) : null}
          {tx.tags?.map((tag) => (
            <span
              key={tag}
              className="shrink-0 rounded border border-line bg-surface-2 px-1 text-[9.5px] text-fg-muted"
            >
              #{tag}
            </span>
          ))}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p className={cn('text-[13px] font-medium tabular', amountTone)}>
          {prefix}
          <Money value={tx.amount} decimals />
        </p>
        <p className="text-[11px] text-fg-subtle">{relativeDay(tx.date)}</p>
      </div>
    </div>
  );
}
