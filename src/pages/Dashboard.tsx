import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '@/lib/store';
import {
  budgetRows,
  cashflowFor,
  cashflowSeries,
  categoryTotals,
  netWorthSeries,
} from '@/lib/analytics';
import {
  averageMonthlyExpense,
  averageMonthlySavings,
  resolveGoalMetrics,
} from '@/lib/goals';
import { buildMsiOverview } from '@/lib/msi';
import { daysUntil } from '@/lib/recurring';
import { cardSummary } from '@/lib/statement';
import {
  addMonths,
  formatDate,
  formatPercent,
  monthKeyOf,
  monthLabelWithYear,
  toISO,
} from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { KpiCard } from '@/components/dashboard/KpiCard';
import { AccountCard } from '@/components/dashboard/AccountCard';
import { NetWorthChart, CategoryDonut, CashflowChart } from '@/components/charts/Charts';
import { Panel, PanelHeader, SectionTitle, EmptyState, Divider } from '@/components/ui/Panel';
import { TransactionRow } from '@/components/transactions/TransactionRow';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { Badge, Progress } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { useQuickAdd } from '@/components/layout/AppShell';
import { cn } from '@/lib/utils';

export function DashboardPage() {
  const { state, balances, netWorth, postRecurring } = useStore();
  const { notify } = useToast();
  const { format } = useMoney();
  const { openTransactionDialog } = useQuickAdd();
  const navigate = useNavigate();
  const [month, setMonth] = useState(() => monthKeyOf(new Date()));

  const points = useMemo(() => netWorthSeries(state), [state]);
  const flow = useMemo(() => cashflowFor(state, month), [state, month]);
  const previousFlow = useMemo(() => cashflowFor(state, addMonths(month, -1)), [state, month]);
  const history = useMemo(() => cashflowSeries(state, 12), [state]);
  const categories = useMemo(() => categoryTotals(state, month), [state, month]);
  const budgetRowsAll = useMemo(() => budgetRows(state, month), [state, month]);
  const budgets = budgetRowsAll.slice(0, 4);
  const budgetTotals = useMemo(
    () => budgetRowsAll.reduce(
      (acc, row) => ({ budget: acc.budget + row.budget, spent: acc.spent + row.spent }),
      { budget: 0, spent: 0 },
    ),
    [budgetRowsAll],
  );

  const recent = useMemo(
    () =>
      [...state.transactions]
        .filter((tx) => !tx.excluded)
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        .slice(0, 7),
    [state.transactions],
  );

  const visibleAccounts = state.accounts.filter(
    (account) => !account.archived && !account.hiddenOnDashboard,
  );

  const netWorthSpark = points.slice(-45).map((point) => point.value);
  const monthAgoValue =
    points.find((point) => {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 30);
      return point.date >= cutoff.toISOString().slice(0, 10);
    })?.value ?? netWorth;
  const netWorthDelta =
    monthAgoValue !== 0 ? ((netWorth - monthAgoValue) / Math.abs(monthAgoValue)) * 100 : 0;

  const pct = (value: number, base: number) => (base !== 0 ? ((value - base) / Math.abs(base)) * 100 : 0);

  const totalAsses = points[points.length - 1]?.assets ?? 0;
  const totalDebt = points[points.length - 1]?.debts ?? 0;

  const donutData = categories.slice(0, 6).map((row) => ({
    name: row.category?.name ?? 'Sin categoría',
    value: row.total,
    color: row.category?.color ?? '#6b7280',
  }));
  const othersTotal = categories.slice(6).reduce((acc, row) => acc + row.total, 0);
  if (othersTotal > 0) {
    donutData.push({ name: 'Resto', value: othersTotal, color: '#5b6472' });
  }

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 6) return 'Buenas noches';
    if (hour < 13) return 'Buenos días';
    if (hour < 20) return 'Buenas tardes';
    return 'Buenas noches';
  })();

  const today = toISO(new Date());
  const msiOverview = useMemo(() => buildMsiOverview(state, today), [state, today]);
  const upcomingRecurring = useMemo(
    () =>
      state.recurring
        .filter((item) => item.active && daysUntil(item.nextDate, today) <= 14)
        .slice()
        .sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0))
        .slice(0, 4),
    [state.recurring, today],
  );
  const cardsDue = useMemo(
    () =>
      state.accounts
        .filter((acc) => !acc.archived && acc.type === 'credit_card' && !!acc.cycle)
        .map((acc) => ({ account: acc, summary: cardSummary(state, acc, today) }))
        .filter((entry) => entry.summary.payable > 0.005),
    [state, today],
  );

  const avgExpense = useMemo(() => averageMonthlyExpense(state), [state]);
  const avgSavings = useMemo(() => averageMonthlySavings(state), [state]);
  const goals = useMemo(() => {
    const resolved = state.goals.map((goal) => ({
      goal,
      metrics: resolveGoalMetrics(goal, {
        balances,
        avgMonthlyExpense: avgExpense,
        avgMonthlySavings: avgSavings,
      }),
    }));
    return resolved
      .sort((a, b) => {
        if (!!a.goal.pinned !== !!b.goal.pinned) return a.goal.pinned ? -1 : 1;
        if (a.metrics.done !== b.metrics.done) return a.metrics.done ? 1 : -1;
        return b.metrics.progress - a.metrics.progress;
      })
      .slice(0, 3);
  }, [state.goals, balances, avgExpense, avgSavings]);

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('es-ES', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
        title={`${greeting}, ${state.settings.displayName.split(' ')[0] || 'bienvenido'}`}
        description={
          flow.expense > 0
            ? `Este mes has gastado ${format(flow.expense)} y ahorrado ${format(Math.max(0, flow.net))}.`
            : 'Aún no hay movimientos este mes. Añade el primero para empezar.'
        }
        actions={
          <>
            <MonthPicker value={month} onChange={setMonth} />
            <Button variant="secondary" size="md" onClick={() => navigate('/informes')}>
              <Icon name="ChartColumn" className="size-3.5" />
              Informe
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Patrimonio neto"
          value={<Money value={netWorth} />}
          delta={netWorthDelta}
          deltaLabel="últimos 30 días"
          icon="Scale"
          spark={netWorthSpark}
          color="var(--accent)"
        />
        <KpiCard
          label="Ingresos"
          value={<Money value={flow.income} />}
          delta={pct(flow.income, previousFlow.income)}
          icon="ArrowDownRight"
          spark={history.map((point) => point.income)}
          color="var(--positive)"
        />
        <KpiCard
          label="Gastos"
          value={<Money value={flow.expense} />}
          delta={pct(flow.expense, previousFlow.expense)}
          inverse
          icon="ArrowUpRight"
          spark={history.map((point) => point.expense)}
          color="var(--negative)"
        />
        <KpiCard
          label="Tasa de ahorro"
          value={formatPercent(flow.savingsRate, 0)}
          delta={flow.savingsRate - previousFlow.savingsRate}
          deltaUnit="points"
          deltaLabel="vs mes anterior"
          icon="PiggyBank"
          spark={history.map((point) => point.savingsRate)}
          color="var(--warning)"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="overflow-hidden xl:col-span-2">
          <NetWorthChart points={points} />
          <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
            <div className="px-5 py-3">
              <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Activos</p>
              <p className="mt-0.5 text-[13.5px] font-semibold text-fg tabular">
                <Money value={totalAsses} />
              </p>
            </div>
            <div className="px-5 py-3">
              <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Deudas</p>
              <p className="mt-0.5 text-[13.5px] font-semibold text-fg tabular">
                <Money value={totalDebt} />
              </p>
            </div>
            <div className="px-5 py-3">
              <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Cuentas</p>
              <p className="mt-0.5 text-[13.5px] font-semibold text-fg tabular">
                {visibleAccounts.length}
              </p>
            </div>
          </div>
        </Panel>

        <Panel className="flex flex-col overflow-hidden">
          <PanelHeader
            title="Gasto por categoría"
            subtitle="Dónde se ha ido el dinero"
            action={
              <Link
                to="/informes"
                className="text-[11.5px] font-medium text-accent hover:underline"
              >
                Detalle
              </Link>
            }
          />
          {categories.length === 0 ? (
            <EmptyState
              icon={<Icon name="ChartPie" className="size-5" />}
              title="Sin gastos este mes"
              description="Cuando registres gastos verás aquí el reparto por categoría."
            />
          ) : (
            <>
              <CategoryDonut data={donutData} total={flow.expense} height={172} />
              <ul className="mt-1 space-y-1 px-4 pt-1 pb-3">
                {donutData.map((slice) => (
                  <li key={slice.name} className="flex items-center gap-2 py-0.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-fg-muted">
                      {slice.name}
                    </span>
                    <span className="shrink-0 text-[11.5px] font-medium text-fg tabular">
                      <Money value={slice.value} />
                    </span>
                    <span className="w-9 shrink-0 text-right text-[11px] text-fg-subtle tabular">
                      {Math.round((slice.value / Math.max(1, flow.expense)) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>

      <section>
        <SectionTitle
          action={
            <Link
              to="/cuentas"
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-fg-muted transition-colors hover:text-fg"
            >
              Gestionar cuentas
              <Icon name="ChevronRight" className="size-3" />
            </Link>
          }
        >
          Tus cuentas
        </SectionTitle>
        {visibleAccounts.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<Icon name="Wallet" className="size-5" />}
              title="Todavía no hay cuentas"
              description="Añade una cuenta corriente, una tarjeta o una cartera de inversión para empezar."
              action={
                <Button variant="primary" size="sm" onClick={() => navigate('/cuentas')}>
                  Añadir cuenta
                </Button>
              }
            />
          </Panel>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleAccounts.map((account) => (
              <AccountCard key={account.id} account={account} series={points} />
            ))}
          </div>
        )}
      </section>

      {upcomingRecurring.length > 0 || cardsDue.length > 0 || msiOverview.activePurchases.length > 0 ? (
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Próximos vencimientos y compromisos"
            subtitle="Recurrentes próximos, cortes por pagar y cuota MSI del periodo"
            action={
              <Link to="/informes" className="text-[11.5px] font-medium text-accent hover:underline">
                Ver liquidez
              </Link>
            }
          />
          <div className="grid gap-3 border-t border-line p-4 md:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface-2/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10.5px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
                  Recurrentes (14d)
                </span>
                <Link to="/recurrentes" className="text-[11px] font-medium text-accent hover:underline">
                  Ver todos
                </Link>
              </div>
              {upcomingRecurring.length === 0 ? (
                <p className="text-[12px] text-fg-subtle">Sin cargos próximos en 14 días.</p>
              ) : (
                <ul className="space-y-2">
                  {upcomingRecurring.map((item) => {
                    const delta = daysUntil(item.nextDate, today);
                    return (
                      <li key={item.id} className="flex items-center justify-between gap-2 text-[12px]">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-fg">{item.name}</p>
                          <p className="text-[10.5px] text-fg-subtle">
                            {delta < 0 ? (
                              <span className="text-warning">Vencido ({Math.abs(delta)}d)</span>
                            ) : delta === 0 ? (
                              <span className="text-accent">Hoy</span>
                            ) : (
                              formatDate(item.nextDate, 'short')
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="font-medium text-fg tabular">
                            <Money value={item.amount} decimals />
                          </span>
                          {delta <= 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                postRecurring(item.id);
                                notify(`"${item.name}" registrado`);
                              }}
                              className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-fg hover:bg-accent-hover"
                            >
                              Registrar
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-line bg-surface-2/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10.5px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
                  Tarjetas por pagar
                </span>
                <Link to="/cuentas" className="text-[11px] font-medium text-accent hover:underline">
                  Cuentas
                </Link>
              </div>
              {cardsDue.length === 0 ? (
                <p className="text-[12px] text-fg-subtle">Sin cortes pendientes de liquidar.</p>
              ) : (
                <ul className="space-y-2">
                  {cardsDue.map(({ account, summary }) => (
                    <li key={account.id} className="flex items-center justify-between gap-2 text-[12px]">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-fg">{account.name}</p>
                        <p className="text-[10.5px] text-fg-subtle">
                          {summary.dueDate ? `Vence ${formatDate(summary.dueDate, 'medium')}` : 'Pendiente'}
                        </p>
                      </div>
                      <Badge tone="warning">
                        <Money value={summary.payable} decimals />
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-line bg-surface-2/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10.5px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
                  Compras a MSI
                </span>
                <Link to="/msi" className="text-[11px] font-medium text-accent hover:underline">
                  Detalle
                </Link>
              </div>
              {msiOverview.activePurchases.length === 0 ? (
                <p className="text-[12px] text-fg-subtle">Sin compras activas a meses.</p>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[11.5px] text-fg-subtle">Cuota actual</span>
                    <span className="text-[15px] font-semibold text-accent tabular">
                      <Money value={msiOverview.currentMonthlyTotal} decimals />
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                    <span className="text-fg-subtle">Deuda pendiente</span>
                    <span className="font-medium text-fg tabular">
                      <Money value={msiOverview.totalRemaining} />
                    </span>
                  </div>
                  <p className="text-[10.5px] text-fg-subtle">
                    {msiOverview.activePurchases.length}{' '}
                    {msiOverview.activePurchases.length === 1 ? 'compra activa' : 'compras activas'} · próx. mes{' '}
                    <Money value={msiOverview.nextMonthTotal} decimals />
                  </p>
                </div>
              )}
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="overflow-hidden xl:col-span-2">
          <PanelHeader
            title="Últimos movimientos"
            subtitle={`${state.transactions.length} movimientos registrados`}
            action={
              <Link to="/transacciones" className="text-[11.5px] font-medium text-accent hover:underline">
                Ver todos
              </Link>
            }
          />
          {recent.length === 0 ? (
            <EmptyState
              icon={<Icon name="Receipt" className="size-5" />}
              title="Sin movimientos todavía"
              description="Registra tu primer gasto o ingreso y aparecerá aquí."
              action={
                <Button variant="primary" size="sm" onClick={openTransactionDialog}>
                  Añadir movimiento
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-line/70">
              {recent.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  tx={tx}
                  onClick={() => navigate(`/transacciones?q=${encodeURIComponent(tx.description)}`)}
                />
              ))}
            </div>
          )}
        </Panel>

        <Panel className="flex flex-col overflow-hidden">
          <PanelHeader
            title="Presupuestos"
            subtitle="Ritmo de gasto del mes"
            action={
              <Link to="/presupuestos" className="text-[11.5px] font-medium text-accent hover:underline">
                Editar
              </Link>
            }
          />
          {budgets.length === 0 ? (
            <EmptyState
              icon={<Icon name="Target" className="size-5" />}
              title="Sin presupuestos"
              description="Define un límite mensual por categoría y controla el ritmo."
              action={
                <Button variant="secondary" size="sm" onClick={() => navigate('/presupuestos')}>
                  Crear presupuesto
                </Button>
              }
            />
          ) : (
            <ul className="space-y-3 px-4 pb-4">
              {budgets.map((row) => (
                <li key={row.category.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: row.category.color }}
                      />
                      <span className="truncate text-[12.5px] font-medium text-fg">
                        {row.category.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-fg-subtle tabular">
                      <span className={cn(row.status === 'over' && 'font-medium text-negative')}>
                        <Money value={row.spent} />
                      </span>
                      {' / '}
                      <Money value={row.budget} />
                    </span>
                  </div>
                  <Progress
                    value={row.progress}
                    tone={row.status === 'over' ? 'negative' : row.status === 'watch' ? 'warning' : 'positive'}
                    height="h-1.5"
                  />
                  <p className="mt-1 text-[10.5px] text-fg-subtle">
                    {row.remaining < -0.5 ? (
                      <span className="font-medium text-negative">
                        Excedido en <Money value={Math.abs(row.remaining)} />
                      </span>
                    ) : (
                      <>
                        Quedan <Money value={Math.max(0, row.remaining)} /> ·{' '}
                        {Math.round(row.progress)}% usado
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {budgetRowsAll.length > 0 ? (
            <div className="mt-auto flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
              <span className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">
                Total presupuestado
              </span>
              <span className="text-[11.5px] text-fg-muted tabular">
                <span className="font-medium text-fg">
                  <Money value={budgetTotals.spent} />
                </span>{' '}
                / <Money value={budgetTotals.budget} />
              </span>
            </div>
          ) : null}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="overflow-hidden xl:col-span-2">
          <PanelHeader
            title="Flujo de caja"
            subtitle="Ingresos frente a gastos, últimos 6 meses"
            action={
              <div className="flex items-center gap-3 text-[10.5px] text-fg-subtle">
                <span className="flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-positive" /> Ingresos
                </span>
                <span className="flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-negative" /> Gastos
                </span>
              </div>
            }
          />
          <div className="px-2 pb-3">
            <CashflowChart data={history.slice(-6)} height={192} />
          </div>
          <Divider />
          <div className="grid grid-cols-3 divide-x divide-line">
            <div className="px-4 py-2.5">
              <p className="text-[10.5px] text-fg-subtle uppercase">Media ingresos</p>
              <p className="text-[12.5px] font-semibold text-fg tabular">
                <Money value={history.reduce((acc, point) => acc + point.income, 0) / Math.max(1, history.length)} />
              </p>
            </div>
            <div className="px-4 py-2.5">
              <p className="text-[10.5px] text-fg-subtle uppercase">Media gastos</p>
              <p className="text-[12.5px] font-semibold text-fg tabular">
                <Money value={history.reduce((acc, point) => acc + point.expense, 0) / Math.max(1, history.length)} />
              </p>
            </div>
            <div className="px-4 py-2.5">
              <p className="text-[10.5px] text-fg-subtle uppercase">Media ahorro</p>
              <p className="text-[12.5px] font-semibold text-fg tabular">
                <Money value={history.reduce((acc, point) => acc + point.net, 0) / Math.max(1, history.length)} />
              </p>
            </div>
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader
            title="Objetivos"
            subtitle="Tu progreso de ahorro"
            action={
              <Link to="/objetivos" className="text-[11.5px] font-medium text-accent hover:underline">
                Ver todos
              </Link>
            }
          />
          {goals.length === 0 ? (
            <EmptyState
              icon={<Icon name="PiggyBank" className="size-5" />}
              title="Sin objetivos activos"
              description="Crea una meta y sigue su avance mes a mes."
            />
          ) : (
            <ul className="space-y-3 px-4 pb-4">
              {goals.map(({ goal, metrics }) => (
                <li key={goal.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Icon
                        name={goal.icon ?? 'PiggyBank'}
                        className="size-3.5 shrink-0 text-fg-subtle"
                      />
                      <span className="truncate text-[12.5px] font-medium text-fg">{goal.name}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-fg-subtle tabular">
                      {Math.round(metrics.progress)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${Math.min(100, metrics.progress)}%`, backgroundColor: goal.color }}
                    />
                  </div>
                  <p className="mt-1 text-[10.5px] text-fg-subtle tabular">
                    <Money value={metrics.effectiveSaved} /> de <Money value={metrics.effectiveTarget} />
                    {goal.deadline ? ` · ${monthLabelWithYear(goal.deadline.slice(0, 7))}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="flex items-center justify-center gap-1.5 pt-2 pb-1 text-[11px] text-fg-subtle">
        <Icon name="ShieldCheck" className="size-3.5" />
        Tus datos viven solo en este navegador
      </div>
    </div>
  );
}
