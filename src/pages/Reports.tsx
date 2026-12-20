import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import {
  cashflowFor,
  cashflowSeries,
  categoryTotals,
  dailySpendSeries,
  merchantTotals,
  monthTransactions,
  tagTotals,
  weekdaySpend,
} from '@/lib/analytics';
import { buildLiquidityProjection } from '@/lib/liquidity';
import { addMonths, daysInMonth, formatDate, monthKeyOf, monthLabel } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { Panel, PanelHeader, EmptyState } from '@/components/ui/Panel';
import { Icon } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Field';
import { CashflowChart, DailyBars, LiquidityChart, WeekdayBars } from '@/components/charts/Charts';
import { downloadFile, toCSV } from '@/lib/download';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

export function ReportsPage() {
  const { state, updateSettings } = useStore();
  const { format } = useMoney();
  const { notify } = useToast();
  const [month, setMonth] = useState(() => monthKeyOf(new Date()));
  const [liqDays, setLiqDays] = useState<'30' | '60' | '90'>('30');
  const [includeSavings, setIncludeSavings] = useState(false);

  const msiMode = state.settings.msiBudgetMode ?? 'purchase';
  const liquidity = useMemo(
    () => buildLiquidityProjection(state, { days: Number(liqDays), includeSavings }),
    [state, liqDays, includeSavings],
  );
  const tags = useMemo(() => tagTotals(state, month), [state, month]);

  const flow = useMemo(() => cashflowFor(state, month), [state, month]);
  const previous = useMemo(() => cashflowFor(state, addMonths(month, -1)), [state, month]);
  const history = useMemo(() => cashflowSeries(state, 12), [state]);
  const totals = useMemo(() => categoryTotals(state, month), [state, month]);
  const prevTotals = useMemo(() => categoryTotals(state, addMonths(month, -1)), [state, month]);
  const merchants = useMemo(() => merchantTotals(state, month, 7), [state, month]);
  const weekdays = useMemo(() => weekdaySpend(state, month), [state, month]);
  const daily = useMemo(() => dailySpendSeries(state, month), [state, month]);

  const prevMap = new Map(prevTotals.map((row) => [row.category?.id ?? 'none', row.total]));

  const daysInSelected = daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1);
  const isCurrent = month === monthKeyOf(new Date());
  const elapsed = isCurrent ? new Date().getDate() : daysInSelected;
  const avgDaily = flow.expense / Math.max(1, elapsed);

  const topCategory = totals[0];
  const monthDelta = previous.expense > 0 ? ((flow.expense - previous.expense) / previous.expense) * 100 : 0;

  const biggest = useMemo(() => {
    const txs = monthTransactions(state, month).filter((tx) => tx.type === 'expense');
    return txs.sort((a, b) => b.amount - a.amount)[0] ?? null;
  }, [state, month]);

  const savingsRateAvg =
    history.filter((point) => point.income > 0).reduce((acc, point) => acc + point.savingsRate, 0) /
    Math.max(1, history.filter((point) => point.income > 0).length);

  const exportReport = () => {
    const rows: Array<Array<string | number>> = [
      ['Categoría', monthLabel(month, 'long'), monthLabel(addMonths(month, -1), 'long'), 'Variación %'],
      ...totals.map((row) => {
        const prev = prevMap.get(row.category?.id ?? 'none') ?? 0;
        return [
          row.category?.name ?? 'Sin categoría',
          Math.round(row.total * 100) / 100,
          Math.round(prev * 100) / 100,
          prev > 0 ? Math.round(((row.total - prev) / prev) * 1000) / 10 : '',
        ];
      }),
    ];
    downloadFile(`vaulta-informe-${month}.csv`, toCSV(rows), 'text/csv');
    notify('Informe exportado');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Análisis"
        title="Informes"
        description="Qué cambia de un mes a otro, dónde se concentra el gasto y a qué ritmo ahorras."
        actions={
          <>
            <Segmented
              value={msiMode}
              onChange={(next) => updateSettings({ msiBudgetMode: next })}
              options={[
                { value: 'purchase', label: 'MSI compra' },
                { value: 'installments', label: 'MSI por cuota' },
              ]}
            />
            <MonthPicker value={month} onChange={setMonth} />
            <Button variant="secondary" size="md" onClick={exportReport} disabled={totals.length === 0}>
              <Icon name="Download" className="size-3.5" />
              Exportar
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <InsightCard
          label="Gasto medio diario"
          value={format(avgDaily)}
          hint={isCurrent ? `${elapsed} días transcurridos` : 'mes completo'}
          tone="neutral"
        />
        <InsightCard
          label="Categoría principal"
          value={topCategory ? topCategory.category?.name ?? 'Sin categoría' : '—'}
          hint={topCategory ? `${Math.round(topCategory.share)}% del gasto · ${format(topCategory.total)}` : 'Sin gastos'}
          tone="neutral"
        />
        <InsightCard
          label="Variación mensual"
          value={`${monthDelta > 0 ? '+' : ''}${monthDelta.toFixed(1)}%`}
          hint={monthDelta > 0 ? 'más gasto que el mes anterior' : 'menos gasto que el mes anterior'}
          tone={monthDelta > 0 ? 'negative' : 'positive'}
        />
        <InsightCard
          label="Mayor movimiento"
          value={biggest ? format(biggest.amount) : '—'}
          hint={biggest ? biggest.merchant : 'Sin gastos este mes'}
          tone="neutral"
        />
      </div>

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Flujo de caja"
          subtitle="Últimos 12 meses de ingresos y gastos"
          action={
            <div className="flex items-center gap-4 text-[10.5px] text-fg-subtle">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-positive" /> Ingresos
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-negative" /> Gastos
              </span>
            </div>
          }
        />
        <div className="px-2 pb-2">
          <CashflowChart data={history} height={244} />
        </div>
        <div className="grid grid-cols-2 divide-x divide-line border-t border-line sm:grid-cols-4">
          <Stat label="Ingresos (mes)" value={format(flow.income)} tone="positive" />
          <Stat label="Gastos (mes)" value={format(flow.expense)} tone="negative" />
          <Stat label="Ahorro (mes)" value={format(flow.net)} tone={flow.net >= 0 ? 'positive' : 'negative'} />
          <Stat label="Tasa media (12m)" value={`${savingsRateAvg.toFixed(0)}%`} tone="neutral" />
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="overflow-hidden xl:col-span-2">
          <PanelHeader
            title="Comparativa por categoría"
            subtitle={`${monthLabel(month, 'long')} frente a ${monthLabel(addMonths(month, -1), 'long')}`}
          />
          {totals.length === 0 ? (
            <EmptyState
              icon={<Icon name="ChartColumn" className="size-5" />}
              title="Sin datos para este mes"
              description="Elige otro mes o registra movimientos."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left">
                <thead>
                  <tr className="border-y border-line text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">
                    <th className="py-1.5 pr-3 pl-4 font-medium">Categoría</th>
                    <th className="px-3 py-1.5 text-right font-medium">Este mes</th>
                    <th className="px-3 py-1.5 text-right font-medium">Anterior</th>
                    <th className="px-3 py-1.5 text-right font-medium">Var.</th>
                    <th className="py-1.5 pr-4 pl-3 font-medium">Peso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {totals.map((row) => {
                    const key = row.category?.id ?? 'none';
                    const prev = prevMap.get(key) ?? 0;
                    const delta = prev > 0 ? ((row.total - prev) / prev) * 100 : null;
                    return (
                      <tr key={key} className="transition-colors hover:bg-surface-hover/40">
                        <td className="py-2 pr-3 pl-4">
                          <span className="flex items-center gap-2">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: row.category?.color ?? '#6b7280' }}
                            />
                            <span className="truncate text-[12.5px] text-fg">
                              {row.category?.name ?? 'Sin categoría'}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right text-[12.5px] font-medium text-fg tabular">
                          <Money value={row.total} />
                        </td>
                        <td className="px-3 py-2 text-right text-[12px] text-fg-subtle tabular">
                          <Money value={prev} />
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2 text-right text-[12px] font-medium tabular',
                            delta === null
                              ? 'text-fg-subtle'
                              : delta > 0
                                ? 'text-negative'
                                : 'text-positive',
                          )}
                        >
                          {delta === null ? 'nuevo' : `${delta > 0 ? '+' : ''}${delta.toFixed(0)}%`}
                        </td>
                        <td className="py-2 pr-4 pl-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-active">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${row.share}%`,
                                  backgroundColor: row.category?.color ?? '#6b7280',
                                }}
                              />
                            </div>
                            <span className="w-7 text-[10.5px] text-fg-subtle tabular">
                              {Math.round(row.share)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel className="overflow-hidden">
            <PanelHeader title="Comercios" subtitle="Donde más has gastado" />
            {merchants.length === 0 ? (
              <EmptyState title="Sin comercios" description="No hay gastos este mes." />
            ) : (
              <ul className="space-y-2 px-4 pb-4">
                {merchants.map((merchant, index) => {
                  const max = merchants[0]?.total ?? 1;
                  return (
                    <li key={merchant.merchant}>
                      <div className="mb-1 flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="w-3 shrink-0 text-[10px] text-fg-subtle tabular">{index + 1}</span>
                          <span className="truncate text-[12.5px] text-fg">{merchant.merchant}</span>
                        </span>
                        <span className="shrink-0 text-[11.5px] font-medium text-fg tabular">
                          <Money value={merchant.total} />
                        </span>
                      </div>
                      <div className="ml-5 h-1 overflow-hidden rounded-full bg-surface-active">
                        <div
                          className="h-full rounded-full bg-accent/70"
                          style={{ width: `${(merchant.total / max) * 100}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader title="Por día de la semana" subtitle="Cuándo gastas más" />
            <div className="pb-3">
              <WeekdayBars data={weekdays} height={140} />
            </div>
          </Panel>
        </div>
      </div>

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Gasto diario"
          subtitle={`${monthLabel(month, 'long')} · ${format(flow.expense)} en total`}
          action={
            <span className="text-[11px] text-fg-subtle tabular">
              máx. <Money value={Math.max(...daily.map((point) => point.total), 0)} />
            </span>
          }
        />
        <div className="px-2 pb-3">
          <DailyBars data={daily} height={168} />
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="overflow-hidden xl:col-span-2">
          <PanelHeader
            title={`Proyección de liquidez (${liqDays} días)`}
            subtitle="Saldo líquido proyectado cruzando recurrentes y próximos pagos de tarjetas"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIncludeSavings((prev) => !prev)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                    includeSavings
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-2 text-fg-muted hover:text-fg',
                  )}
                >
                  {includeSavings ? 'Incluyendo ahorro' : 'Solo corriente y efectivo'}
                </button>
                <Segmented
                  value={liqDays}
                  onChange={setLiqDays}
                  options={[
                    { value: '30', label: '30d' },
                    { value: '60', label: '60d' },
                    { value: '90', label: '90d' },
                  ]}
                />
              </div>
            }
          />
          <div className="px-2 pb-2">
            <LiquidityChart data={liquidity.points} height={212} />
          </div>
          <div className="grid grid-cols-2 divide-x divide-line border-t border-line sm:grid-cols-4">
            <Stat label="Saldo actual" value={format(liquidity.startingBalance)} tone="neutral" />
            <Stat
              label={`Al día ${liqDays}`}
              value={format(liquidity.endingBalance)}
              tone={liquidity.endingBalance >= liquidity.startingBalance ? 'positive' : 'negative'}
            />
            <Stat
              label={`Mínimo (${formatDate(liquidity.minDate, 'short')})`}
              value={format(liquidity.minBalance)}
              tone={liquidity.minBalance < 0 ? 'negative' : 'neutral'}
            />
            <Stat
              label="Flujo neto"
              value={format(liquidity.totalInflows - liquidity.totalOutflows)}
              tone={liquidity.totalInflows >= liquidity.totalOutflows ? 'positive' : 'negative'}
            />
          </div>
        </Panel>

        <Panel className="flex flex-col overflow-hidden">
          <PanelHeader
            title="Próximos cargos y abonos"
            subtitle={`${liquidity.events.length} movimientos previstos`}
          />
          {liquidity.events.length === 0 ? (
            <EmptyState
              icon={<Icon name="Calendar" className="size-5" />}
              title="Sin movimientos previstos"
              description="Configura recurrentes o ciclos de tarjeta para proyectar tu liquidez."
            />
          ) : (
            <ul className="max-h-[290px] divide-y divide-line/60 overflow-y-auto px-4 pb-3">
              {liquidity.events.slice(0, 14).map((ev) => (
                <li key={ev.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-fg">{ev.label}</p>
                    <p className="truncate text-[10.5px] text-fg-subtle">
                      {formatDate(ev.date, 'short')} · {ev.accountName}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 font-medium tabular',
                      ev.delta >= 0 ? 'text-positive' : 'text-fg',
                    )}
                  >
                    <Money value={ev.delta} sign decimals />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {tags.length > 0 ? (
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Gasto por etiquetas"
            subtitle={`Etiquetas usadas en ${monthLabel(month, 'long')}`}
          />
          <div className="grid gap-2 px-5 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            {tags.map((item) => (
              <div
                key={item.tag}
                className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium text-accent">#{item.tag}</p>
                  <p className="text-[10.5px] text-fg-subtle">
                    {item.count} {item.count === 1 ? 'movimiento' : 'movimientos'}
                  </p>
                </div>
                <span className="shrink-0 text-[13px] font-semibold text-fg tabular">
                  <Money value={item.total} decimals />
                </span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

function InsightCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone: 'neutral' | 'positive' | 'negative';
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">{label}</p>
      <p
        className={cn(
          'mt-1 truncate text-[17px] leading-tight font-semibold tracking-[-0.02em]',
          tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-fg',
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-fg-subtle">{hint}</p>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'neutral';
}) {
  return (
    <div className="px-4 py-2.5">
      <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">{label}</p>
      <p
        className={cn(
          'text-[13px] font-semibold tabular',
          tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-fg',
        )}
      >
        {value}
      </p>
    </div>
  );
}
