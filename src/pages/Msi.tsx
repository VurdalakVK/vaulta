import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '@/lib/store';
import type { Account, Transaction } from '@/lib/types';
import {
  buildMsiOverview,
  simulateMsiAddition,
  type MsiPurchase,
  type MsiSliceStatus,
} from '@/lib/msi';
import { FINANCING_OPTIONS } from '@/lib/statement';
import { formatDate, formatPercent, toISO } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, PanelHeader, EmptyState, Divider } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Segmented, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Badge, Progress } from '@/components/ui/Primitives';
import { MsiProjectionChart } from '@/components/charts/Charts';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';
import { CardPeriodsDialog } from '@/components/accounts/CardPeriodsDialog';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type StatusFilter = 'active' | 'completed' | 'all';
type SortKey = 'ending-soon' | 'remaining-desc' | 'monthly-desc' | 'date-desc';

const SLICE_STATUS_META: Record<
  MsiSliceStatus,
  { label: string; tone: 'positive' | 'warning' | 'accent' | 'neutral' }
> = {
  paid: { label: 'Pagada', tone: 'positive' },
  billed: { label: 'Por pagar', tone: 'warning' },
  open: { label: 'En curso', tone: 'accent' },
  future: { label: 'Programada', tone: 'neutral' },
};

export function MsiPage() {
  const { state, updateTransaction, addTransaction } = useStore();
  const { notify } = useToast();
  const navigate = useNavigate();

  const overview = useMemo(() => buildMsiOverview(state), [state]);
  const creditCards = useMemo(
    () => state.accounts.filter((account) => !account.archived && account.type === 'credit_card'),
    [state.accounts],
  );
  const paymentSources = useMemo(
    () =>
      state.accounts.filter(
        (account) =>
          !account.archived &&
          account.type !== 'credit_card' &&
          account.type !== 'loan',
      ),
    [state.accounts],
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [accountFilter, setAccountFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('ending-soon');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [txPreset, setTxPreset] = useState<{
    amount?: number;
    accountId?: string;
    months?: number;
    description?: string;
  }>({});
  const [periodsAccount, setPeriodsAccount] = useState<Account | null>(null);
  const [settling, setSettling] = useState<MsiPurchase | null>(null);

  // Simulador MSI
  const [simOpen, setSimOpen] = useState(false);
  const [simAmount, setSimAmount] = useState('1200');
  const [simMonths, setSimMonths] = useState(12);
  const [simAccountId, setSimAccountId] = useState('');

  const effectiveSimAccount = useMemo(
    () =>
      creditCards.find((c) => c.id === simAccountId) ??
      (accountFilter !== 'all' ? creditCards.find((c) => c.id === accountFilter) : undefined) ??
      creditCards[0] ??
      null,
    [creditCards, simAccountId, accountFilter],
  );

  const simulation = useMemo(() => {
    if (!simOpen) return null;
    const numeric = Number(simAmount.replace(',', '.'));
    return simulateMsiAddition(overview, {
      amount: numeric,
      months: simMonths,
      account: effectiveSimAccount,
    });
  }, [simOpen, simAmount, simMonths, effectiveSimAccount, overview]);

  const defaultCardId = useMemo(() => {
    if (accountFilter !== 'all') return accountFilter;
    return creditCards[0]?.id ?? state.accounts[0]?.id;
  }, [accountFilter, creditCards, state.accounts]);

  const effectiveStatusFilter: StatusFilter =
    statusFilter === 'active' &&
    overview.activePurchases.length === 0 &&
    overview.completedPurchases.length > 0
      ? 'all'
      : statusFilter;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = overview.purchases.filter((purchase) => {
      if (effectiveStatusFilter === 'active' && purchase.status === 'completed') return false;
      if (effectiveStatusFilter === 'completed' && purchase.status !== 'completed') return false;
      if (accountFilter !== 'all' && purchase.tx.accountId !== accountFilter) return false;
      if (!q) return true;
      const haystack = `${purchase.tx.description} ${purchase.tx.merchant} ${
        purchase.account?.name ?? ''
      } ${purchase.category?.name ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });

    return list.slice().sort((a, b) => {
      switch (sort) {
        case 'remaining-desc':
          return b.remainingAmount - a.remainingAmount;
        case 'monthly-desc':
          return b.monthlyAmount - a.monthlyAmount;
        case 'date-desc':
          return a.tx.date < b.tx.date ? 1 : a.tx.date > b.tx.date ? -1 : 0;
        case 'ending-soon':
        default: {
          if (a.status === 'completed' && b.status !== 'completed') return 1;
          if (a.status !== 'completed' && b.status === 'completed') return -1;
          return a.lastDue < b.lastDue ? -1 : a.lastDue > b.lastDue ? 1 : 0;
        }
      }
    });
  }, [overview.purchases, effectiveStatusFilter, accountFilter, query, sort]);

  const paidPct =
    overview.totalOriginal > 0 ? (overview.totalPaid / overview.totalOriginal) * 100 : 0;

  const openNewMsi = () => {
    setEditing(null);
    setTxPreset({ accountId: defaultCardId, months: 12 });
    setDialogOpen(true);
  };

  const openFromSimulator = () => {
    const numeric = Number(simAmount.replace(',', '.'));
    setEditing(null);
    setTxPreset({
      amount: Number.isFinite(numeric) && numeric > 0 ? numeric : undefined,
      accountId: effectiveSimAccount?.id ?? defaultCardId,
      months: simMonths,
    });
    setDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Patrimonio"
        title="Compras a MSI"
        description="Controla tus compras a meses sin intereses, cuotas mensuales y cuándo terminan."
        actions={
          creditCards.length > 0 ? (
            <>
              <Button
                variant={simOpen ? 'secondary' : 'ghost'}
                size="md"
                onClick={() => setSimOpen((prev) => !prev)}
              >
                <Icon name="Sparkles" className="size-3.5 text-warning" />
                {simOpen ? 'Ocultar simulador' : 'Simular compra'}
              </Button>
              <Button variant="primary" size="md" onClick={openNewMsi}>
                <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
                Nueva compra MSI
              </Button>
            </>
          ) : (
            <Button variant="primary" size="md" onClick={() => navigate('/cuentas')}>
              <Icon name="CreditCard" className="size-3.5" />
              Añadir tarjeta
            </Button>
          )
        }
      />

      {simOpen && creditCards.length > 0 ? (
        <Panel className="overflow-hidden border-warning/30">
          <PanelHeader
            title="Simulador de compra a MSI"
            subtitle="Previsualiza el impacto en tu cuota mensual y en tu línea de crédito antes de comprar."
            action={
              simulation ? (
                <Button variant="primary" size="sm" onClick={openFromSimulator}>
                  <Icon name="Plus" className="size-3.5" />
                  Registrar esta compra
                </Button>
              ) : null
            }
          />
          <div className="grid gap-4 border-t border-line px-5 py-4 lg:grid-cols-3">
            <div className="grid gap-3 sm:grid-cols-3 lg:col-span-2">
              <Field label="Importe de la compra" htmlFor="sim-amount">
                <Input
                  id="sim-amount"
                  value={simAmount}
                  onChange={(event) => setSimAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="1200"
                />
              </Field>
              <Field label="Tarjeta" htmlFor="sim-card">
                <Select
                  id="sim-card"
                  value={effectiveSimAccount?.id ?? ''}
                  onChange={(event) => setSimAccountId(event.target.value)}
                >
                  {creditCards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Plazo (meses)" htmlFor="sim-months">
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {FINANCING_OPTIONS.map((months) => (
                    <button
                      key={months}
                      type="button"
                      onClick={() => setSimMonths(months)}
                      className={cn(
                        'rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                        simMonths === months
                          ? 'border-warning bg-warning-soft text-warning'
                          : 'border-line bg-surface-2 text-fg-subtle hover:text-fg',
                      )}
                    >
                      {months}
                    </button>
                  ))}
                </div>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface-2/60 p-3">
              <div>
                <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Nueva cuota</p>
                <p className="mt-0.5 text-[16px] font-semibold text-warning tabular">
                  {simulation ? <Money value={simulation.monthlyInstallment} decimals /> : '—'}
                </p>
                <p className="text-[10.5px] text-fg-subtle">
                  {simulation ? `termina ${formatDate(simulation.lastDueDate, 'short')}` : 'sin importe'}
                </p>
              </div>
              <div>
                <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Próximo mes total</p>
                <p className="mt-0.5 text-[16px] font-semibold text-fg tabular">
                  {simulation ? <Money value={simulation.nextMonthTotal} decimals /> : '—'}
                </p>
                <p className="text-[10.5px] text-fg-subtle">
                  {simulation && simulation.newLimitSharePct !== null
                    ? `${formatPercent(simulation.newLimitSharePct, 0)} del límite`
                    : 'sumado a tus MSI'}
                </p>
              </div>
            </div>
          </div>
        </Panel>
      ) : null}

      {creditCards.length === 0 && overview.purchases.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="CreditCard" className="size-5" />}
            title="Necesitas una tarjeta de crédito"
            description="Las compras a meses sin intereses se registran sobre tarjetas de crédito con ciclo de corte y vencimiento."
            action={
              <Button variant="primary" size="sm" onClick={() => navigate('/cuentas')}>
                Crear tarjeta en Cuentas
              </Button>
            }
          />
        </Panel>
      ) : overview.purchases.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="CreditCard" className="size-5" />}
            title="Sin compras a meses sin intereses"
            description="Registra una compra en tu tarjeta y marca la opción «A meses sin intereses» para seguir aquí cada cuota y ver cómo baja tu deuda mes a mes."
            action={
              <Button variant="primary" size="sm" onClick={openNewMsi}>
                Registrar primera compra MSI
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile
              label="Deuda pendiente MSI"
              value={<Money value={overview.totalRemaining} decimals={overview.totalRemaining < 1000} />}
              hint={
                overview.activePurchases.length > 0
                  ? (
                    <>
                      de <Money value={overview.totalOriginal} /> originales
                    </>
                  )
                  : 'Todo liquidado'
              }
              icon="Scale"
            />
            <KpiTile
              label="Cuota periodo actual"
              value={<Money value={overview.currentMonthlyTotal} decimals />}
              hint={
                <>
                  próximo mes <Money value={overview.nextMonthTotal} decimals />
                </>
              }
              icon="Calendar"
              tone="accent"
            />
            <KpiTile
              label="Ya pagado"
              value={<Money value={overview.totalPaid} decimals={overview.totalPaid < 1000} />}
              hint={`${formatPercent(paidPct, 0)} amortizado en activas`}
              icon="CheckCircle2"
              tone="positive"
            />
            <KpiTile
              label="Última cuota"
              value={overview.lastDueDate ? formatDate(overview.lastDueDate, 'medium') : '—'}
              hint={
                overview.nextEndingPurchase
                  ? `Próx. fin: ${overview.nextEndingPurchase.tx.description}`
                  : `${overview.completedPurchases.length} finalizadas`
              }
              icon="TrendingDown"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Panel className="overflow-hidden xl:col-span-2">
              <PanelHeader
                title="Calendario de cuotas futuras"
                subtitle="Pagos mensuales programados según la fecha de vencimiento de cada tarjeta"
                action={
                  <div className="flex items-center gap-3 text-[11px] text-fg-subtle">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-accent" />
                      Actual
                    </span>
                    {simulation ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-1.5 rounded-full bg-warning" />
                        Simulada
                      </span>
                    ) : null}
                  </div>
                }
              />
              {(simulation ? simulation.projection : overview.projection).length === 0 ? (
                <EmptyState
                  icon={<Icon name="CheckCircle2" className="size-5 text-positive" />}
                  title="Sin cuotas pendientes"
                  description="Todas tus compras a MSI ya han sido liquidadas."
                />
              ) : (
                <>
                  <div className="px-2 pb-2">
                    <MsiProjectionChart
                      data={simulation ? simulation.projection : overview.projection}
                      height={210}
                    />
                  </div>
                  <Divider />
                  <div className="grid grid-cols-3 divide-x divide-line">
                    <div className="px-4 py-2.5">
                      <p className="text-[10.5px] text-fg-subtle uppercase">Compras activas</p>
                      <p className="text-[13px] font-semibold text-fg tabular">
                        {overview.activePurchases.length}
                      </p>
                    </div>
                    <div className="px-4 py-2.5">
                      <p className="text-[10.5px] text-fg-subtle uppercase">Por facturar</p>
                      <p className="text-[13px] font-semibold text-fg tabular">
                        <Money value={overview.totalFuture} />
                      </p>
                    </div>
                    <div className="px-4 py-2.5">
                      <p className="text-[10.5px] text-fg-subtle uppercase">Meses restantes</p>
                      <p className="text-[13px] font-semibold text-fg tabular">
                        {overview.projection.length}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </Panel>

            <Panel className="flex flex-col overflow-hidden">
              <PanelHeader
                title="Por tarjeta"
                subtitle="Compromiso MSI sobre tu crédito"
              />
              {overview.cardBreakdowns.length === 0 ? (
                <EmptyState
                  icon={<Icon name="CreditCard" className="size-5" />}
                  title="Sin tarjetas con MSI"
                  description="Tus tarjetas activas no tienen compras a plazos."
                />
              ) : (
                <div className="divide-y divide-line/70">
                  {overview.cardBreakdowns.map((row) => {
                    const isSelected = accountFilter === row.account.id;
                    return (
                      <div key={row.account.id} className="px-4 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="size-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: row.account.color }}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-fg">
                                {row.account.name}
                              </p>
                              <p className="truncate text-[11px] text-fg-subtle">
                                {row.account.institution} · {row.activeCount}{' '}
                                {row.activeCount === 1 ? 'activa' : 'activas'}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-[13px] font-semibold text-fg tabular">
                              <Money value={row.pendingTotal} />
                            </p>
                            <p className="text-[10.5px] text-fg-subtle tabular">
                              <Money value={row.monthlyCurrent} decimals />/mes
                            </p>
                          </div>
                        </div>

                        {row.limitSharePct !== null ? (
                          <div className="mt-2.5">
                            <div className="mb-1 flex items-center justify-between text-[10.5px] text-fg-subtle">
                              <span>Límite comprometido en MSI</span>
                              <span className="tabular">{formatPercent(row.limitSharePct, 0)}</span>
                            </div>
                            <Progress
                              value={row.limitSharePct}
                              tone={
                                row.limitSharePct > 60
                                  ? 'negative'
                                  : row.limitSharePct > 35
                                    ? 'warning'
                                    : 'accent'
                              }
                              height="h-1"
                            />
                          </div>
                        ) : null}

                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setAccountFilter(isSelected ? 'all' : row.account.id)
                            }
                            className={cn(
                              'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                              isSelected
                                ? 'border-accent bg-accent-soft text-accent'
                                : 'border-line bg-surface-2 text-fg-muted hover:text-fg',
                            )}
                          >
                            {isSelected ? 'Mostrando esta tarjeta' : 'Filtrar compras'}
                          </button>
                          {row.account.cycle ? (
                            <button
                              type="button"
                              onClick={() => setPeriodsAccount(row.account)}
                              className="ml-auto text-[11px] font-medium text-accent hover:underline"
                            >
                              Ver periodos
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>

          <Panel className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
              <Segmented
                value={effectiveStatusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'active', label: `Activas (${overview.activePurchases.length})` },
                  { value: 'completed', label: `Finalizadas (${overview.completedPurchases.length})` },
                  { value: 'all', label: `Todas (${overview.purchases.length})` },
                ]}
              />

              <div className="relative min-w-[180px] flex-1">
                <Icon
                  name="Search"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle"
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar compra o comercio…"
                  className="pl-8"
                />
              </div>

              {creditCards.length > 1 ? (
                <Select
                  value={accountFilter}
                  onChange={(event) => setAccountFilter(event.target.value)}
                  className="w-auto min-w-[140px]"
                >
                  <option value="all">Todas las tarjetas</option>
                  {creditCards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                    </option>
                  ))}
                </Select>
              ) : null}

              <Select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
                className="w-auto min-w-[160px]"
              >
                <option value="ending-soon">Próxima a terminar</option>
                <option value="remaining-desc">Mayor saldo pendiente</option>
                <option value="monthly-desc">Mayor cuota mensual</option>
                <option value="date-desc">Compra más reciente</option>
              </Select>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={<Icon name="ListFilter" className="size-5" />}
                title="Ninguna compra MSI coincide"
                description="Prueba a cambiar el filtro de estado o limpiar la búsqueda."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('all');
                      setAccountFilter('all');
                      setQuery('');
                    }}
                  >
                    Ver todas
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-line/70">
                {filtered.map((purchase) => (
                  <MsiPurchaseRow
                    key={purchase.tx.id}
                    purchase={purchase}
                    expanded={expandedId === purchase.tx.id}
                    onToggleExpand={() =>
                      setExpandedId((prev) => (prev === purchase.tx.id ? null : purchase.tx.id))
                    }
                    onEdit={() => {
                      setEditing(purchase.tx);
                      setDialogOpen(true);
                    }}
                    onSettle={() => setSettling(purchase)}
                  />
                ))}
              </div>
            )}
          </Panel>
        </>
      )}

      <TransactionDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
          setTxPreset({});
        }}
        transaction={editing}
        defaultType="expense"
        defaultAccountId={txPreset.accountId ?? defaultCardId}
        defaultAmount={txPreset.amount}
        defaultDescription={txPreset.description}
        defaultFinancingMonths={txPreset.months ?? 12}
      />

      <CardPeriodsDialog
        account={periodsAccount}
        open={!!periodsAccount}
        onClose={() => setPeriodsAccount(null)}
      />

      <MsiSettleModal
        purchase={settling}
        paymentSources={paymentSources}
        onClose={() => setSettling(null)}
        onApply={(patch, paymentTransfer) => {
          if (!settling) return;
          updateTransaction(settling.tx.id, { financing: patch });
          if (paymentTransfer) {
            addTransaction({
              accountId: paymentTransfer.sourceAccountId,
              transferAccountId: settling.tx.accountId,
              date: toISO(new Date()),
              description: `Liquidación MSI · ${settling.tx.description}`,
              merchant: settling.account?.name ?? settling.tx.merchant,
              amount: paymentTransfer.amount,
              type: 'transfer',
              categoryId: null,
            });
          }
          notify(
            patch.settledEarlyAt
              ? 'Compra MSI marcada como liquidada'
              : 'Avance de cuotas actualizado',
          );
          setSettling(null);
        }}
      />
    </div>
  );
}

function KpiTile({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: React.ReactNode;
  hint: React.ReactNode;
  icon: string;
  tone?: 'neutral' | 'accent' | 'positive';
}) {
  const valueClass =
    tone === 'accent' ? 'text-accent' : tone === 'positive' ? 'text-positive' : 'text-fg';
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">
          {label}
        </p>
        <Icon name={icon} className="size-3.5 shrink-0 text-fg-subtle" />
      </div>
      <p className={cn('mt-1.5 text-[21px] leading-none font-semibold tracking-[-0.025em] tabular', valueClass)}>
        {value}
      </p>
      <p className="mt-1.5 truncate text-[11px] text-fg-subtle">{hint}</p>
    </div>
  );
}

function MsiPurchaseRow({
  purchase,
  expanded,
  onToggleExpand,
  onEdit,
  onSettle,
}: {
  purchase: MsiPurchase;
  expanded: boolean;
  onToggleExpand: () => void;
  onEdit: () => void;
  onSettle: () => void;
}) {
  const color = purchase.category?.color ?? purchase.account?.color ?? '#8272ff';
  const remainingSlices = purchase.months - purchase.paidCount;

  return (
    <div>
      <div className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover/40 lg:flex-row lg:items-center lg:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] border"
            style={{
              backgroundColor: `${color}17`,
              borderColor: `${color}2b`,
              color,
            }}
          >
            <Icon name={purchase.category?.icon ?? 'CreditCard'} className="size-4" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-[13.5px] font-medium text-fg">
                {purchase.tx.description}
              </p>
              <Badge tone="accent">{purchase.months} MSI</Badge>
              {purchase.status === 'completed' ? (
                <Badge tone="positive">Liquidada</Badge>
              ) : purchase.status === 'pending_payment' ? (
                <Badge tone="warning">Último corte pendiente</Badge>
              ) : null}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-fg-subtle">
              <span>{purchase.tx.merchant}</span>
              <span>·</span>
              <span>Compra {formatDate(purchase.tx.date, 'medium')}</span>
              {purchase.account ? (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: purchase.account.color }}
                    />
                    {purchase.account.name}
                  </span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:w-[540px] lg:shrink-0 lg:items-center">
          <div>
            <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Cuota</p>
            <p className="text-[13px] font-semibold text-fg tabular">
              <Money value={purchase.monthlyAmount} decimals />
              <span className="text-[11px] font-normal text-fg-subtle">/mes</span>
            </p>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-1 text-[10.5px] text-fg-subtle">
              <span>Progreso</span>
              <span className="font-medium text-fg-muted tabular">
                {purchase.paidCount}/{purchase.months}
              </span>
            </div>
            <Progress
              value={purchase.progressPct}
              tone={purchase.status === 'completed' ? 'positive' : 'accent'}
              height="h-1.5"
            />
            <p className="mt-1 text-[10px] text-fg-subtle">
              {purchase.status === 'completed'
                ? 'Completada'
                : purchase.openSlice
                  ? `Cuota ${purchase.openSlice.index} en curso`
                  : `${remainingSlices} por liquidar`}
            </p>
          </div>

          <div>
            <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Pendiente</p>
            <p className="text-[13px] font-semibold text-fg tabular">
              <Money value={purchase.remainingAmount} decimals />
            </p>
            <p className="text-[10px] text-fg-subtle tabular">
              de <Money value={purchase.tx.amount} />
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 lg:justify-end">
            <div className="lg:text-right">
              <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">
                {purchase.status === 'completed' ? 'Finalizó' : 'Finaliza'}
              </p>
              <p className="text-[12px] font-medium text-fg-muted tabular">
                {formatDate(purchase.lastDue, 'medium')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {purchase.status !== 'completed' ||
              purchase.tx.financing?.settledEarlyAt ||
              (purchase.tx.financing?.settledMonths ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={onSettle}
                  className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-positive-soft hover:text-positive"
                  aria-label={`Adelantar o liquidar ${purchase.tx.description}`}
                  title="Liquidar o adelantar cuotas"
                >
                  <Icon name="CheckCircle2" className="size-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={onEdit}
                className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
                aria-label={`Editar ${purchase.tx.description}`}
                title="Editar compra"
              >
                <Icon name="Pencil" className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleExpand}
                className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
                aria-label={expanded ? 'Ocultar cuotas' : 'Ver cuotas'}
                aria-expanded={expanded}
                title={expanded ? 'Ocultar cuotas' : 'Ver cuotas'}
              >
                <Icon
                  name="ChevronDown"
                  className={cn('size-4 transition-transform', expanded && 'rotate-180')}
                />
              </button>
            </div>
          </div>
        </div>
      </div>

      {expanded ? (
        <div className="border-t border-line/70 bg-surface-2/40 px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-subtle">
            <span>
              Desglose de {purchase.months} cuotas · primer corte{' '}
              {formatDate(purchase.firstCutoff, 'medium')}
            </span>
            <span>
              Pagado <strong className="text-fg tabular"><Money value={purchase.paidAmount} decimals /></strong> ·
              Por pagar/futuro <strong className="text-fg tabular"><Money value={purchase.remainingAmount} decimals /></strong>
            </span>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {purchase.slices.map((slice) => {
              const meta = SLICE_STATUS_META[slice.status];
              return (
                <div
                  key={slice.index}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2',
                    slice.status === 'open'
                      ? 'border-accent/35 bg-accent-soft/40'
                      : slice.status === 'billed'
                        ? 'border-warning/35 bg-warning-soft/30'
                        : 'border-line bg-surface',
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-medium text-fg tabular">
                      Cuota {slice.index}/{slice.total}
                    </p>
                    <p className="truncate text-[10px] text-fg-subtle">
                      Vence {formatDate(slice.period.due, 'medium')}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[12px] font-semibold text-fg tabular">
                      <Money value={slice.amount} decimals />
                    </p>
                    <Badge tone={meta.tone} className="mt-0.5 px-1 py-0 text-[9.5px]">
                      {meta.label}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MsiSettleModal({
  purchase,
  paymentSources,
  onClose,
  onApply,
}: {
  purchase: MsiPurchase | null;
  paymentSources: Account[];
  onClose: () => void;
  onApply: (
    financing: NonNullable<Transaction['financing']>,
    paymentTransfer?: { sourceAccountId: string; amount: number },
  ) => void;
}) {
  const [settledCount, setSettledCount] = useState(0);
  const [liquidateAll, setLiquidateAll] = useState(true);
  const [recordTransfer, setRecordTransfer] = useState(false);
  const [sourceId, setSourceId] = useState('');

  const effectiveOpen = !!purchase;
  const effectiveSource = sourceId || paymentSources[0]?.id || '';
  const currentPaid = purchase?.paidCount ?? 0;
  const maxMonths = purchase?.months ?? 1;

  useEffect(() => {
    if (!purchase) return;
    setLiquidateAll(true);
    setRecordTransfer(false);
    setSettledCount(Math.min(purchase.months, purchase.paidCount + 1));
  }, [purchase]);

  const activeCount = useMemo(() => {
    if (!purchase) return 0;
    return settledCount > 0 ? Math.min(maxMonths, settledCount) : Math.min(maxMonths, currentPaid + 1);
  }, [purchase, settledCount, maxMonths, currentPaid]);

  if (!purchase) return null;

  const hasCustomOverride =
    !!purchase.tx.financing?.settledEarlyAt || (purchase.tx.financing?.settledMonths ?? 0) > 0;

  const submit = () => {
    const baseMonths = purchase.tx.financing?.months ?? purchase.months;
    if (liquidateAll) {
      onApply(
        {
          months: baseMonths,
          settledMonths: baseMonths,
          settledEarlyAt: toISO(new Date()),
        },
        recordTransfer && effectiveSource && purchase.remainingAmount > 0
          ? { sourceAccountId: effectiveSource, amount: purchase.remainingAmount }
          : undefined,
      );
      return;
    }

    onApply({
      months: baseMonths,
      settledMonths: activeCount,
    });
  };

  return (
    <Modal
      open={effectiveOpen}
      onClose={onClose}
      size="md"
      title="Liquidar o adelantar MSI"
      description={`${purchase.tx.description} · pendiente ${purchase.months - purchase.paidCount} de ${purchase.months} cuotas`}
      footer={
        <>
          {hasCustomOverride ? (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto text-fg-muted"
              onClick={() =>
                onApply({
                  months: purchase.tx.financing?.months ?? purchase.months,
                })
              }
            >
              Restablecer cálculo automático
            </Button>
          ) : null}
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="md" onClick={submit}>
            {liquidateAll ? 'Liquidar compra' : 'Guardar avance'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setLiquidateAll(true)}
            className={cn(
              'rounded-xl border p-3 text-left transition-colors',
              liquidateAll
                ? 'border-positive bg-positive-soft/60'
                : 'border-line bg-surface-2 hover:border-line-strong',
            )}
          >
            <p className="text-[12.5px] font-medium text-fg">Liquidar saldo restante</p>
            <p className="mt-0.5 text-[11px] text-fg-subtle">
              Consolida el resto (<Money value={purchase.remainingAmount} decimals />) hoy y cierra las cuotas futuras.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setLiquidateAll(false);
              setSettledCount(Math.min(purchase.months, purchase.paidCount + 1));
            }}
            className={cn(
              'rounded-xl border p-3 text-left transition-colors',
              !liquidateAll
                ? 'border-accent bg-accent-soft/50'
                : 'border-line bg-surface-2 hover:border-line-strong',
            )}
          >
            <p className="text-[12.5px] font-medium text-fg">Adelantar cuotas</p>
            <p className="mt-0.5 text-[11px] text-fg-subtle">
              Marca cuántas cuotas ya llevas pagadas sin cerrar toda la compra.
            </p>
          </button>
        </div>

        {liquidateAll ? (
          paymentSources.length > 0 && purchase.remainingAmount > 0 ? (
            <div className="space-y-2.5 rounded-xl border border-line bg-surface-2/60 p-3">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={recordTransfer}
                  onChange={(event) => setRecordTransfer(event.target.checked)}
                  className="mt-0.5 size-3.5 cursor-pointer accent-[var(--accent)]"
                />
                <span>
                  <span className="block text-[12.5px] font-medium text-fg">
                    Registrar pago en la tarjeta (<Money value={purchase.remainingAmount} decimals />)
                  </span>
                  <span className="block text-[11px] text-fg-subtle">
                    Crea una transferencia hacia {purchase.account?.name ?? 'la tarjeta'} para reflejar el pago en tu saldo.
                  </span>
                </span>
              </label>

              {recordTransfer ? (
                <Field label="Desde la cuenta" htmlFor="settle-source">
                  <Select
                    id="settle-source"
                    value={effectiveSource}
                    onChange={(event) => setSourceId(event.target.value)}
                  >
                    {paymentSources.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
            </div>
          ) : null
        ) : (
          <div className="rounded-xl border border-line bg-surface-2/60 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12.5px] font-medium text-fg">Cuotas marcadas como pagadas</p>
                <p className="text-[11px] text-fg-subtle">
                  {activeCount} de {purchase.months} cuotas
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="icon-sm"
                  onClick={() => setSettledCount(Math.max(0, activeCount - 1))}
                  disabled={activeCount <= 0}
                  aria-label="Restar cuota"
                >
                  −
                </Button>
                <span className="w-10 text-center text-[14px] font-semibold text-fg tabular">
                  {activeCount}
                </span>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  onClick={() => setSettledCount(Math.min(purchase.months, activeCount + 1))}
                  disabled={activeCount >= purchase.months}
                  aria-label="Sumar cuota"
                >
                  +
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
