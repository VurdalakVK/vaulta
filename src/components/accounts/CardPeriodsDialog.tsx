import { useMemo, useState } from 'react';
import type { Account } from '@/lib/types';
import { useStore } from '@/lib/store';
import { cardSummary } from '@/lib/statement';
import { formatDate } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Primitives';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';
import { cn } from '@/lib/utils';

export function CardPeriodsDialog({
  account,
  open,
  onClose,
}: {
  account: Account | null;
  open: boolean;
  onClose: () => void;
}) {
  const { state, balances } = useStore();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const summary = useMemo(
    () => (account ? cardSummary(state, account) : null),
    [state, account],
  );

  const defaultSourceId = useMemo(() => {
    const preferred = state.accounts.find(
      (entry) =>
        !entry.archived &&
        entry.id !== account?.id &&
        (entry.type === 'checking' || entry.type === 'savings' || entry.type === 'cash'),
    );
    return preferred?.id ?? state.accounts.find((entry) => entry.id !== account?.id)?.id;
  }, [state.accounts, account?.id]);

  if (!account || !account.cycle || !summary) return null;

  const past = summary.statements
    .filter((statement) => statement.status !== 'future')
    .slice()
    .reverse();
  const future = summary.statements.filter((statement) => statement.status === 'future');

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Periodos · ${account.name}`}
      description={`Corte el día ${account.cycle.cutoffDay}, vence el día ${account.cycle.dueDay}`}
      footer={
        <>
          <span className="mr-auto text-[11.5px] text-fg-subtle">
            {summary.overdue > 0 ? (
              <>
                +{' '}
                <span className="font-medium text-negative">
                  <Money value={summary.overdue} />
                </span>{' '}
                de cortes anteriores sin pagar
              </>
            ) : (
              'Sin cortes anteriores pendientes'
            )}
          </span>
          <span className="text-[11.5px] text-fg-subtle">
            Deuda total{' '}
            <span className="font-medium text-fg tabular">
              <Money value={Math.abs(balances[account.id] ?? 0)} />
            </span>
            {account.creditLimit ? (
              <>
                {' '}
                de <Money value={account.creditLimit} />
              </>
            ) : null}
          </span>
          {summary.payable > 0 ? (
            <Button variant="primary" size="sm" onClick={() => setPayOpen(true)}>
              <Icon name="ArrowLeftRight" className="size-3.5" />
              Registrar pago
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">A pagar</p>
            <p className="mt-0.5 text-[19px] leading-none font-semibold text-fg tabular">
              <Money value={summary.payable} />
            </p>
            <p className="mt-1 text-[10.5px] text-fg-subtle">
              {summary.lastClosed
                ? `vence ${formatDate(summary.dueDate ?? '', 'medium')}`
                : 'sin cortes'}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">En curso</p>
            <p className="mt-0.5 text-[19px] leading-none font-semibold text-fg-muted tabular">
              <Money value={summary.inProgress} />
            </p>
            <p className="mt-1 text-[10.5px] text-fg-subtle">
              {summary.open
                ? `corta el ${formatDate(summary.open.period.cutoff, 'medium')}`
                : 'sin periodo abierto'}
            </p>
          </div>
          <div className="col-span-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5 sm:col-span-1">
            <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Próximas cuotas</p>
            <p className="mt-0.5 text-[19px] leading-none font-semibold text-fg-muted tabular">
              <Money value={future.reduce((total, statement) => total + statement.charges, 0)} />
            </p>
            <p className="mt-1 text-[10.5px] text-fg-subtle">
              en {future.length} {future.length === 1 ? 'periodo' : 'periodos'}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-line">
          {past.length === 0 ? (
            <p className="px-4 py-6 text-center text-[12.5px] text-fg-subtle">
              Todavía no hay movimientos en esta tarjeta.
            </p>
          ) : (
            <div className="divide-y divide-line/70">
              {past.map((statement) => {
                const isOpen = expanded === statement.period.id;
                return (
                  <div key={statement.period.id}>
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : statement.period.id)}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-hover/50"
                    >
                      <Icon
                        name="ChevronRight"
                        className={cn(
                          'size-3.5 shrink-0 text-fg-subtle transition-transform',
                          isOpen && 'rotate-90',
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-fg">
                          Corte {formatDate(statement.period.cutoff, 'medium')}
                        </span>
                        <span className="block truncate text-[10.5px] text-fg-subtle">
                          {statement.items.length} cargos · vence{' '}
                          {formatDate(statement.period.due, 'medium')}
                        </span>
                      </span>
                      <span className="min-h-[30px] shrink-0 text-right">
                        <span className="block text-[12.5px] font-medium text-fg tabular">
                          <Money value={statement.charges} decimals />
                        </span>
                        {statement.status === 'open' ? (
                          <span className="block text-[10.5px] text-fg-subtle">en curso</span>
                        ) : statement.settled ? null : (
                          <span className="block text-[10.5px] text-fg-subtle tabular">
                            debe <Money value={statement.pending} />
                          </span>
                        )}
                      </span>
                      <span className="shrink-0">
                        {statement.status === 'open' ? (
                          <Badge tone="accent">En curso</Badge>
                        ) : statement.settled ? (
                          <Badge tone="positive">Pagado</Badge>
                        ) : (
                          <Badge tone="warning">Pendiente</Badge>
                        )}
                      </span>
                    </button>

                    {isOpen ? (
                      <div className="border-t border-line/70 bg-surface-2/40">
                        {statement.items.length === 0 ? (
                          <p className="px-4 py-3 pl-10 text-[11.5px] text-fg-subtle">
                            Sin cargos en este periodo.
                          </p>
                        ) : (
                          <ul className="divide-y divide-line/50">
                            {statement.items.map((item) => (
                              <li
                                key={item.key}
                                className="flex items-center gap-3 px-3.5 py-1.5 pl-10"
                              >
                                <span className="w-14 shrink-0 text-[10.5px] text-fg-subtle tabular">
                                  {formatDate(item.date, 'short')}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[12px] text-fg-muted">
                                  {item.description}
                                  {item.installment ? (
                                    <span className="ml-1.5 rounded border border-line px-1 text-[9.5px] text-fg-subtle">
                                      {item.installment.index}/{item.installment.total}
                                    </span>
                                  ) : null}
                                </span>
                                <span
                                  className={cn(
                                    'shrink-0 text-[12px] font-medium tabular',
                                    item.amount < 0 ? 'text-positive' : 'text-fg',
                                  )}
                                >
                                  <Money value={item.amount} decimals />
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {future.length > 0 ? (
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-subtle">
            <Icon name="Info" className="mt-0.5 size-3.5 shrink-0" />
            Las cuotas de {future.length} {future.length === 1 ? 'periodo' : 'periodos'} siguientes
            ya están comprometidas por compras a meses sin intereses, pero todavía no se han
            cargado.
          </p>
        ) : null}
      </div>

      <TransactionDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        defaultType="transfer"
        defaultAccountId={defaultSourceId}
        defaultTransferAccountId={account.id}
        defaultAmount={summary.payable}
        defaultDescription={`Pago tarjeta ${account.name}`}
      />
    </Modal>
  );
}
