import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import type { Category } from '@/lib/types';
import { budgetRows, categoryTotals } from '@/lib/analytics';
import { elapsedFractionOfMonth, monthKeyOf, monthLabel } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { Panel, PanelHeader, EmptyState, SectionTitle } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Segmented, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { Badge } from '@/components/ui/Primitives';
import { Sparkline } from '@/components/charts/Charts';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

export function BudgetsPage() {
  const { state, updateCategory, updateSettings } = useStore();
  const { notify } = useToast();
  const { format } = useMoney();
  const msiMode = state.settings.msiBudgetMode ?? 'purchase';
  const [month, setMonth] = useState(() => monthKeyOf(new Date()));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [formCategory, setFormCategory] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [error, setError] = useState('');

  const rows = useMemo(() => budgetRows(state, month), [state, month]);
  const totals = useMemo(() => {
    const budget = rows.reduce((acc, row) => acc + row.budget, 0);
    const spent = rows.reduce((acc, row) => acc + row.spent, 0);
    return { budget, spent, remaining: budget - spent, progress: budget > 0 ? (spent / budget) * 100 : 0 };
  }, [rows]);

  const unbudgeted = useMemo(() => {
    const totalsByCategory = categoryTotals(state, month);
    return totalsByCategory.filter(
      (row) => row.category && row.category.kind === 'expense' && (!row.category.budget || row.category.budget <= 0),
    );
  }, [state, month]);

  const expenseCategories = state.categories.filter(
    (category) => category.kind === 'expense' && (!category.budget || category.budget <= 0),
  );

  const elapsed = elapsedFractionOfMonth(month);
  const daysLeft = (() => {
    const now = new Date();
    if (month !== monthKeyOf(now)) return 0;
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return last - now.getDate();
  })();
  const projected = elapsed > 0 ? totals.spent / elapsed : totals.spent;

  const openNew = () => {
    setEditing(null);
    setFormCategory(expenseCategories[0]?.id ?? '');
    setFormAmount('');
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setFormCategory(category.id);
    setFormAmount(String(category.budget ?? ''));
    setError('');
    setDialogOpen(true);
  };

  const submit = () => {
    const amount = Number(formAmount.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('El límite debe ser mayor que cero.');
      return;
    }
    if (!formCategory) {
      setError('Selecciona una categoría.');
      return;
    }
    updateCategory(formCategory, { budget: amount });
    notify(editing ? 'Presupuesto actualizado' : 'Presupuesto creado');
    setDialogOpen(false);
  };

  const remove = (category: Category) => {
    updateCategory(category.id, { budget: undefined });
    notify('Presupuesto eliminado', 'info');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Control de gasto"
        title="Presupuestos"
        description="Límites mensuales por categoría. Compara lo gastado con el ritmo del mes."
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
            <Button variant="primary" size="md" onClick={openNew} disabled={expenseCategories.length === 0 && !editing}>
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Nuevo límite
            </Button>
          </>
        }
      />

      <Panel className="overflow-hidden">
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-[10.5px] tracking-[0.05em] text-fg-subtle uppercase">Presupuesto total</p>
            <p className="mt-1 text-[22px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
              <Money value={totals.budget} />
            </p>
          </div>
          <div>
            <p className="text-[10.5px] tracking-[0.05em] text-fg-subtle uppercase">Gastado</p>
            <p className="mt-1 text-[22px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
              <Money value={totals.spent} />
            </p>
          </div>
          <div>
            <p className="text-[10.5px] tracking-[0.05em] text-fg-subtle uppercase">
              {totals.remaining >= 0 ? 'Disponible' : 'Excedido'}
            </p>
            <p
              className={cn(
                'mt-1 text-[22px] leading-none font-semibold tracking-[-0.025em] tabular',
                totals.remaining >= 0 ? 'text-positive' : 'text-negative',
              )}
            >
              <Money value={Math.abs(totals.remaining)} />
            </p>
          </div>
          <div>
            <p className="text-[10.5px] tracking-[0.05em] text-fg-subtle uppercase">Proyección de cierre</p>
            <p className="mt-1 text-[22px] leading-none font-semibold tracking-[-0.025em] text-fg-muted tabular">
              <Money value={projected} />
            </p>
            <p className="mt-1 text-[10.5px] text-fg-subtle">
              {daysLeft > 0 ? `${daysLeft} días restantes` : 'Mes cerrado'}
            </p>
          </div>
        </div>
        <div className="relative border-t border-line px-5 py-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-active">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                totals.progress > 100 ? 'bg-negative' : totals.progress > 80 ? 'bg-warning' : 'bg-positive',
              )}
              style={{ width: `${Math.min(100, totals.progress)}%` }}
            />
          </div>
          <div
            className="absolute top-0 h-full w-px bg-fg/25"
            style={{ left: `calc(1.25rem + (100% - 2.5rem) * ${elapsed})` }}
            title="Ritmo esperado a día de hoy"
          />
          <div className="mt-2 flex items-center justify-between text-[10.5px] text-fg-subtle">
            <span>{Math.round(totals.progress)}% del presupuesto usado</span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-px bg-fg/40" /> ritmo esperado ({Math.round(elapsed * 100)}%)
            </span>
          </div>
        </div>
      </Panel>

      {rows.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="Target" className="size-5" />}
            title="Sin presupuestos para este mes"
            description="Crea un límite por categoría y te avisaremos cuando el ritmo de gasto se desvíe."
            action={
              <Button variant="primary" size="sm" onClick={openNew}>
                Crear el primero
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const projection = elapsed > 0 && month === monthKeyOf(new Date()) ? row.spent / elapsed : row.spent;
            const willOvershoot = projection > row.budget;
            return (
              <Panel key={row.category.id} className="group overflow-hidden p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border"
                      style={{
                        backgroundColor: `${row.category.color}16`,
                        borderColor: `${row.category.color}2e`,
                        color: row.category.color,
                      }}
                    >
                      <Icon name={row.category.icon} className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-fg">{row.category.name}</p>
                      <p className="text-[11px] text-fg-subtle">
                        Límite <Money value={row.budget} />
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEdit(row.category)}
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
                      aria-label={`Editar ${row.category.name}`}
                    >
                      <Icon name="Pencil" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(row.category)}
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-negative-soft hover:text-negative"
                      aria-label={`Eliminar ${row.category.name}`}
                    >
                      <Icon name="Trash2" className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex items-end justify-between gap-3">
                  <p className="text-[19px] leading-none font-semibold tracking-[-0.02em] text-fg tabular">
                    <Money value={row.spent} />
                    <span className="ml-1 text-[11.5px] font-normal text-fg-subtle">
                      de <Money value={row.budget} />
                    </span>
                  </p>
                  {row.status === 'over' ? (
                    <Badge tone="negative">Excedido</Badge>
                  ) : row.status === 'watch' ? (
                    <Badge tone="warning">Ritmo alto</Badge>
                  ) : (
                    <Badge tone="positive">En ritmo</Badge>
                  )}
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-500',
                      row.status === 'over' ? 'bg-negative' : row.status === 'watch' ? 'bg-warning' : 'bg-positive',
                    )}
                    style={{ width: `${Math.min(100, row.progress)}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] text-fg-subtle">
                  <span>
                    {row.remaining >= 0 ? 'Quedan' : 'Excedido'}{' '}
                    <span className={cn('font-medium tabular', row.remaining < 0 ? 'text-negative' : 'text-fg-muted')}>
                      <Money value={Math.abs(row.remaining)} />
                    </span>
                  </span>
                  <span className={cn('tabular', willOvershoot && 'text-warning')}>
                    Cierre est. <Money value={projection} />
                  </span>
                </div>

                {month === monthKeyOf(new Date()) && row.spent > 0 ? (
                  <div className="mt-2 -mb-1">
                    <Sparkline
                      values={row.cycleSpend.map((point) => point.cumulative)}
                      color={row.category.color}
                      height={22}
                    />
                  </div>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}

      {unbudgeted.length > 0 ? (
        <section>
          <SectionTitle>Gastos sin presupuesto</SectionTitle>
          <Panel className="overflow-hidden">
            <PanelHeader
              title={`${unbudgeted.length} categorías sin límite`}
              subtitle={`${format(unbudgeted.reduce((acc, row) => acc + row.total, 0))} gastados este mes fuera de presupuesto`}
            />
            <div className="divide-y divide-line/60">
              {unbudgeted.slice(0, 6).map((row) => (
                <div key={row.category?.id ?? 'none'} className="flex items-center gap-3 px-4 py-2.5">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: row.category?.color ?? '#6b7280' }}
                  />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-muted">
                    {row.category?.name ?? 'Sin categoría'}
                  </span>
                  <span className="text-[12px] font-medium text-fg tabular">
                    <Money value={row.total} />
                  </span>
                  {row.category ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(row.category);
                        setFormCategory(row.category!.id);
                        setFormAmount('');
                        setError('');
                        setDialogOpen(true);
                      }}
                    >
                      Poner límite
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </Panel>
        </section>
      ) : null}

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar presupuesto' : 'Nuevo presupuesto'}
        description={`Límite mensual para ${monthLabel(month, 'long')} y los siguientes meses.`}
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={submit}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Categoría" htmlFor="budget-category">
            <Select
              id="budget-category"
              value={formCategory}
              onChange={(event) => setFormCategory(event.target.value)}
              disabled={!!editing}
            >
              {editing ? (
                <option value={editing.id}>{editing.name}</option>
              ) : (
                expenseCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))
              )}
            </Select>
          </Field>
          <Field label="Límite mensual" htmlFor="budget-amount" hint="Se aplica a todos los meses.">
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13px] text-fg-subtle">
                {state.settings.currency === 'EUR' ? '€' : state.settings.currency}
              </span>
              <Input
                id="budget-amount"
                value={formAmount}
                onChange={(event) => setFormAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0"
                className="pl-7"
              />
            </div>
          </Field>
          {error ? (
            <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12.5px] text-negative">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
