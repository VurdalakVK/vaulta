import { addMonths, monthKeyOf, monthLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

export function MonthPicker({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  className?: string;
}) {
  const current = monthKeyOf(new Date());
  const atLatest = value >= current;
  const label = monthLabel(value, 'long');

  return (
    <div
      className={cn(
        'inline-flex h-8 items-center gap-0.5 rounded-lg border border-line bg-surface px-0.5',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onChange(addMonths(value, -1))}
        className="flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg"
        aria-label="Mes anterior"
      >
        <Icon name="ChevronLeft" className="size-3.5" />
      </button>
      <span className="min-w-[104px] px-1 text-center text-[12.5px] font-medium text-fg">
        {label.charAt(0).toUpperCase() + label.slice(1)}
      </span>
      <button
        type="button"
        onClick={() => onChange(addMonths(value, 1))}
        disabled={atLatest}
        className="flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30"
        aria-label="Mes siguiente"
      >
        <Icon name="ChevronRight" className="size-3.5" />
      </button>
    </div>
  );
}
