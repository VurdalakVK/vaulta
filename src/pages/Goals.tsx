import { useMemo, useState } from 'react';
import { useStore, useLookups } from '@/lib/store';
import type { SavingsGoal } from '@/lib/types';
import { CATEGORY_COLORS } from '@/lib/accountMeta';
import {
  averageMonthlyExpense,
  averageMonthlySavings,
  projectGoalCompletion,
  resolveGoalMetrics,
  type GoalMetrics,
} from '@/lib/goals';
import { formatDate, formatPercent, monthLabel, toISO } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, PanelHeader, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Segmented, Select, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon, ICON_CHOICES } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { Badge } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type StatusTab = 'active' | 'completed' | 'all';
type SortKey = 'priority' | 'progress-desc' | 'deadline' | 'target-desc';

interface GoalRow {
  goal: SavingsGoal;
  metrics: GoalMetrics;
}

export function GoalsPage() {
  const { state, balances, addGoal, updateGoal, deleteGoal, contributeGoal } = useStore();
  const { accounts } = useLookups();
  const { notify } = useToast();
  const { format } = useMoney();

  const today = toISO(new Date());
  const avgExpense = useMemo(() => averageMonthlyExpense(state), [state]);
  const avgSavings = useMemo(() => averageMonthlySavings(state), [state]);

  const assetAccounts = useMemo(
    () =>
      state.accounts.filter(
        (acc) => !acc.archived && acc.type !== 'credit_card' && acc.type !== 'loan',
      ),
    [state.accounts],
  );

  const rows: GoalRow[] = useMemo(
    () =>
      state.goals.map((goal) => ({
        goal,
        metrics: resolveGoalMetrics(goal, {
          balances,
          avgMonthlyExpense: avgExpense,
          avgMonthlySavings: avgSavings,
          today,
        }),
      })),
    [state.goals, balances, avgExpense, avgSavings, today],
  );

  const activeRows = useMemo(() => rows.filter((r) => !r.metrics.done), [rows]);
  const completedRows = useMemo(() => rows.filter((r) => r.metrics.done), [rows]);

  const [tab, setTab] = useState<StatusTab>('active');
  const [sort, setSort] = useState<SortKey>('priority');
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  // Simulador de ritmo
  const [simOpen, setSimOpen] = useState(false);
  const [simGoalId, setSimGoalId] = useState('');
  const [simMonthly, setSimMonthly] = useState('300');

  // Modal crear / editar
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SavingsGoal | null>(null);
  const [form, setForm] = useState({
    name: '',
    mode: 'fixed' as 'fixed' | 'emergency',
    target: '',
    emergencyMonths: '6',
    source: 'manual' as 'manual' | 'linked',
    linkedAccountId: '',
    saved: '',
    deadline: '',
    color: CATEGORY_COLORS[0],
    icon: 'PiggyBank',
    pinned: false,
  });
  const [error, setError] = useState('');

  // Modal aportar / transferir
  const [contributing, setContributing] = useState<GoalRow | null>(null);
  const [amount, setAmount] = useState('');
  const [contribNote, setContribNote] = useState('');
  const [contribDate, setContribDate] = useState(today);
  const [withTransfer, setWithTransfer] = useState(false);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');

  const totals = useMemo(() => {
    const saved = rows.reduce((acc, row) => acc + row.metrics.effectiveSaved, 0);
    const target = rows.reduce((acc, row) => acc + row.metrics.effectiveTarget, 0);
    return { saved, target, progress: target > 0 ? (saved / target) * 100 : 0 };
  }, [rows]);

  const effectiveTab: StatusTab =
    tab === 'active' && activeRows.length === 0 && completedRows.length > 0 ? 'all' : tab;

  const visibleRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (effectiveTab === 'active') return !row.metrics.done;
      if (effectiveTab === 'completed') return row.metrics.done;
      return true;
    });
    return filtered.slice().sort((a, b) => {
      switch (sort) {
        case 'progress-desc':
          return b.metrics.progress - a.metrics.progress;
        case 'deadline': {
          const da = a.goal.deadline ?? '9999-12-31';
          const db = b.goal.deadline ?? '9999-12-31';
          return da < db ? -1 : da > db ? 1 : 0;
        }
        case 'target-desc':
          return b.metrics.effectiveTarget - a.metrics.effectiveTarget;
        case 'priority':
        default: {
          if (!!a.goal.pinned !== !!b.goal.pinned) return a.goal.pinned ? -1 : 1;
          if (a.metrics.done !== b.metrics.done) return a.metrics.done ? 1 : -1;
          return b.metrics.progress - a.metrics.progress;
        }
      }
    });
  }, [rows, effectiveTab, sort]);

  // Simulador cálculo
  const simRow = useMemo(
    () => activeRows.find((r) => r.goal.id === simGoalId) ?? activeRows[0] ?? null,
    [activeRows, simGoalId],
  );
  const simNumericMonthly = Math.max(0, Number(simMonthly.replace(',', '.')) || 0);
  const simProjection = useMemo(() => {
    if (!simRow) return null;
    return projectGoalCompletion(simRow.metrics.remaining, simNumericMonthly, today);
  }, [simRow, simNumericMonthly, today]);

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '',
      mode: 'fixed',
      target: '',
      emergencyMonths: '6',
      source: 'manual',
      linkedAccountId: assetAccounts[0]?.id ?? '',
      saved: '',
      deadline: '',
      color: CATEGORY_COLORS[0],
      icon: 'PiggyBank',
      pinned: false,
    });
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (goal: SavingsGoal) => {
    setEditing(goal);
    setForm({
      name: goal.name,
      mode: goal.emergencyMonths && goal.emergencyMonths > 0 ? 'emergency' : 'fixed',
      target: String(goal.target),
      emergencyMonths: String(goal.emergencyMonths ?? 6),
      source: goal.linkedAccountId ? 'linked' : 'manual',
      linkedAccountId: goal.linkedAccountId ?? assetAccounts[0]?.id ?? '',
      saved: String(goal.saved),
      deadline: goal.deadline ?? '',
      color: goal.color,
      icon: goal.icon ?? 'PiggyBank',
      pinned: !!goal.pinned,
    });
    setError('');
    setDialogOpen(true);
  };

  const openContribute = (row: GoalRow) => {
    const linked = row.goal.linkedAccountId;
    const defaultFrom =
      assetAccounts.find((a) => a.id !== linked)?.id ?? assetAccounts[0]?.id ?? '';
    const defaultTo = linked ?? assetAccounts.find((a) => a.id !== defaultFrom)?.id ?? '';
    setContributing(row);
    setAmount('');
    setContribNote('');
    setContribDate(today);
    setWithTransfer(!!linked && !!defaultFrom && !!defaultTo && defaultFrom !== defaultTo);
    setFromAccountId(defaultFrom);
    setToAccountId(defaultTo);
  };

  const submit = () => {
    if (!form.name.trim()) {
      setError('Ponle un nombre al objetivo.');
      return;
    }

    const isEmergency = form.mode === 'emergency';
    const emergencyMonths = Math.max(1, Math.round(Number(form.emergencyMonths) || 0));
    const parsedTarget = Number(form.target.replace(',', '.'));
    const computedEmergencyTarget =
      avgExpense > 0 ? Math.round(avgExpense * emergencyMonths * 100) / 100 : parsedTarget;

    const target = isEmergency ? computedEmergencyTarget : parsedTarget;
    if (!Number.isFinite(target) || target <= 0) {
      setError(
        isEmergency
          ? 'No hay historial de gastos suficiente aún; indica un importe de respaldo.'
          : 'El importe objetivo debe ser mayor que cero.',
      );
      return;
    }

    const isLinked = form.source === 'linked' && !!form.linkedAccountId;
    const saved = isLinked
      ? Math.max(0, balances[form.linkedAccountId] ?? 0)
      : Number(form.saved.replace(',', '.')) || 0;

    const payload: Omit<SavingsGoal, 'id'> = {
      name: form.name.trim(),
      target,
      saved,
      deadline: form.deadline || undefined,
      color: form.color,
      icon: form.icon || 'PiggyBank',
      linkedAccountId: isLinked ? form.linkedAccountId : null,
      emergencyMonths: isEmergency ? emergencyMonths : null,
      pinned: form.pinned,
      contributions: editing?.contributions ?? [],
    };

    if (editing) {
      updateGoal(editing.id, payload);
      notify('Objetivo actualizado');
    } else {
      addGoal(payload);
      notify('Objetivo creado');
    }
    setDialogOpen(false);
  };

  const confirmContribution = () => {
    if (!contributing) return;
    const value = Number(amount.replace(',', '.'));
    if (!Number.isFinite(value) || value === 0) return;

    const canTransfer =
      withTransfer && fromAccountId && toAccountId && fromAccountId !== toAccountId;

    contributeGoal(contributing.goal.id, value, {
      note: contribNote.trim() || undefined,
      date: contribDate || today,
      transfer: canTransfer ? { fromAccountId, toAccountId } : undefined,
    });
    notify(
      canTransfer
        ? value > 0
          ? 'Aportación y traspaso registrados'
          : 'Retiro y traspaso registrados'
        : value > 0
          ? 'Aportación registrada'
          : 'Retiro registrado',
    );
    setContributing(null);
    setAmount('');
    setContribNote('');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Patrimonio"
        title="Objetivos de ahorro"
        description="Conecta tus metas a cuentas reales, proyecta fechas de cumplimiento y sigue cada aportación."
        actions={
          <>
            {activeRows.length > 0 ? (
              <Button
                variant={simOpen ? 'secondary' : 'ghost'}
                size="md"
                onClick={() => setSimOpen((prev) => !prev)}
              >
                <Icon name="Sparkles" className="size-3.5 text-accent" />
                {simOpen ? 'Ocultar simulador' : 'Simulador de ritmo'}
              </Button>
            ) : null}
            <Button variant="primary" size="md" onClick={openNew}>
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Nuevo objetivo
            </Button>
          </>
        }
      />

      {state.goals.length > 0 ? (
        <Panel className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">
                Ahorro acumulado en metas
              </p>
              <p className="mt-1 text-[26px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
                <Money value={totals.saved} />
                <span className="ml-1.5 text-[13px] font-normal text-fg-subtle">
                  de {format(totals.target)}
                </span>
              </p>
            </div>
            <div className="flex items-end gap-6">
              {avgSavings !== 0 ? (
                <div className="hidden text-right sm:block">
                  <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">
                    Capacidad media (6m)
                  </p>
                  <p className="mt-1 text-[16px] leading-none font-semibold text-fg-muted tabular">
                    <Money value={avgSavings} sign />
                    <span className="text-[11px] font-normal text-fg-subtle">/mes</span>
                  </p>
                </div>
              ) : null}
              <div className="text-right">
                <p className="text-[26px] leading-none font-semibold tracking-[-0.025em] text-accent tabular">
                  {formatPercent(totals.progress, 0)}
                </p>
                <p className="mt-1 text-[11px] text-fg-subtle">del total de tus metas</p>
              </div>
            </div>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-active">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${Math.min(100, totals.progress)}%` }}
            />
          </div>
        </Panel>
      ) : null}

      {simOpen && simRow ? (
        <Panel className="overflow-hidden border-accent/30">
          <PanelHeader
            title="Simulador de cumplimiento"
            subtitle="Calcula en qué mes alcanzarías tu meta según lo que puedas aportar cada mes."
          />
          <div className="grid gap-4 border-t border-line px-5 py-4 lg:grid-cols-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
              <Field label="Objetivo" htmlFor="sim-goal">
                <Select
                  id="sim-goal"
                  value={simRow.goal.id}
                  onChange={(e) => setSimGoalId(e.target.value)}
                >
                  {activeRows.map((row) => (
                    <option key={row.goal.id} value={row.goal.id}>
                      {row.goal.name} (faltan {format(row.metrics.remaining)})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Aportación mensual estimada" htmlFor="sim-monthly">
                <div className="space-y-2">
                  <Input
                    id="sim-monthly"
                    value={simMonthly}
                    onChange={(e) => setSimMonthly(e.target.value)}
                    inputMode="decimal"
                    placeholder="300"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[150, 300, 500, 800].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSimMonthly(String(preset))}
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                          simNumericMonthly === preset
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface-2 text-fg-subtle hover:text-fg',
                        )}
                      >
                        <Money value={preset} />
                      </button>
                    ))}
                  </div>
                </div>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface-2/60 p-3.5">
              <div>
                <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Tiempo estimado</p>
                <p className="mt-1 text-[18px] leading-none font-semibold text-accent tabular">
                  {simProjection
                    ? simProjection.monthsNeeded === 0
                      ? '¡Listo!'
                      : `${simProjection.monthsNeeded} ${simProjection.monthsNeeded === 1 ? 'mes' : 'meses'}`
                    : '—'}
                </p>
                <p className="mt-1 text-[11px] text-fg-subtle">
                  {simProjection ? `en ${monthLabel(simProjection.estimatedMonth, 'long')}` : 'indica importe'}
                </p>
              </div>
              <div>
                <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">Faltan</p>
                <p className="mt-1 text-[18px] leading-none font-semibold text-fg tabular">
                  <Money value={simRow.metrics.remaining} />
                </p>
                <p className="mt-1 text-[11px] text-fg-subtle">
                  {simRow.metrics.requiredPerMonth !== null ? (
                    <>
                      meta pide <Money value={simRow.metrics.requiredPerMonth} />/mes
                    </>
                  ) : (
                    'sin fecha límite'
                  )}
                </p>
              </div>
            </div>
          </div>
        </Panel>
      ) : null}

      {state.goals.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="PiggyBank" className="size-5" />}
            title="Sin objetivos todavía"
            description="Un colchón de seguridad, un viaje, un portátil nuevo… ponle nombre, cuenta o fecha límite."
            action={
              <Button variant="primary" size="sm" onClick={openNew}>
                Crear objetivo
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              value={effectiveTab}
              onChange={setTab}
              options={[
                { value: 'active', label: `Activos (${activeRows.length})` },
                { value: 'completed', label: `Completados (${completedRows.length})` },
                { value: 'all', label: `Todos (${rows.length})` },
              ]}
            />
            <Select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="w-auto min-w-[170px]"
            >
              <option value="priority">Orden: Prioridad</option>
              <option value="progress-desc">Más cerca de cumplirse</option>
              <option value="deadline">Fecha límite más cercana</option>
              <option value="target-desc">Mayor importe</option>
            </Select>
          </div>

          {visibleRows.length === 0 ? (
            <Panel>
              <EmptyState
                icon={<Icon name="CheckCircle2" className="size-5 text-positive" />}
                title={effectiveTab === 'completed' ? 'Aún no hay objetivos completados' : 'Todo completado'}
                description={
                  effectiveTab === 'completed'
                    ? 'Cuando alcances el 100 % de una meta aparecerá aquí.'
                    : 'Ya completaste todos tus objetivos actuales.'
                }
              />
            </Panel>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleRows.map((row) => {
                const { goal, metrics } = row;
                const linkedAcc = goal.linkedAccountId ? accounts.get(goal.linkedAccountId) : null;
                const contributions = goal.contributions ?? [];
                const historyOpen = expandedHistory === goal.id;

                return (
                  <Panel key={goal.id} className="group relative flex flex-col overflow-hidden p-4">
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-70"
                      style={{ background: `linear-gradient(90deg, transparent, ${goal.color}, transparent)` }}
                    />

                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className="flex size-8.5 shrink-0 items-center justify-center rounded-[9px] border"
                          style={{
                            backgroundColor: `${goal.color}18`,
                            borderColor: `${goal.color}32`,
                            color: goal.color,
                          }}
                        >
                          <Icon name={goal.icon ?? 'PiggyBank'} className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-medium text-fg">{goal.name}</p>
                          <p className="mt-0.5 text-[11px] text-fg-subtle">
                            {goal.deadline
                              ? `Meta ${formatDate(goal.deadline, 'medium')}`
                              : 'Sin fecha límite'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => updateGoal(goal.id, { pinned: !goal.pinned })}
                          className={cn(
                            'flex size-7 items-center justify-center rounded-md transition-colors',
                            goal.pinned
                              ? 'text-accent hover:bg-accent-soft'
                              : 'text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100',
                          )}
                          title={goal.pinned ? 'Destacado en el inicio' : 'Destacar en el inicio'}
                          aria-label={`Destacar ${goal.name}`}
                        >
                          <Icon name="Pin" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(goal)}
                          className="flex size-7 items-center justify-center rounded-md text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100"
                          aria-label={`Editar ${goal.name}`}
                        >
                          <Icon name="Pencil" className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteGoal(goal.id);
                            notify('Objetivo eliminado', 'info');
                          }}
                          className="flex size-7 items-center justify-center rounded-md text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-negative-soft hover:text-negative focus-visible:opacity-100"
                          aria-label={`Eliminar ${goal.name}`}
                        >
                          <Icon name="Trash2" className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {linkedAcc ? (
                        <Badge tone="neutral">
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: linkedAcc.color }}
                          />
                          {linkedAcc.name}
                        </Badge>
                      ) : null}
                      {metrics.isEmergency ? (
                        <Badge tone="accent">Fondo {goal.emergencyMonths} meses</Badge>
                      ) : null}
                      {metrics.paceLabel && metrics.paceStatus ? (
                        <Badge
                          tone={
                            metrics.paceStatus === 'done' || metrics.paceStatus === 'ahead'
                              ? 'positive'
                              : metrics.paceStatus === 'on_track'
                                ? 'accent'
                                : 'warning'
                          }
                        >
                          {metrics.paceLabel}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="mt-3 flex items-end justify-between gap-2">
                      <p className="text-[19px] leading-none font-semibold tracking-[-0.02em] text-fg tabular">
                        <Money value={metrics.effectiveSaved} />
                      </p>
                      <span
                        className={cn(
                          'text-[12px] font-medium tabular',
                          metrics.done ? 'text-positive' : 'text-fg-muted',
                        )}
                      >
                        {metrics.done ? '¡Completado!' : formatPercent(metrics.progress, 0)}
                      </span>
                    </div>

                    {/* Barra de progreso con marcas de hitos 25/50/75 % */}
                    <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-active">
                      <div
                        className="h-full rounded-full transition-[width] duration-500"
                        style={{ width: `${metrics.progress}%`, backgroundColor: goal.color }}
                      />
                      <span className="pointer-events-none absolute top-0 left-1/4 h-full w-px bg-surface/50" />
                      <span className="pointer-events-none absolute top-0 left-1/2 h-full w-px bg-surface/50" />
                      <span className="pointer-events-none absolute top-0 left-3/4 h-full w-px bg-surface/50" />
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[10.5px] text-fg-subtle">
                      <span>
                        {metrics.done ? (
                          <>Meta <Money value={metrics.effectiveTarget} /></>
                        ) : (
                          <>
                            Faltan{' '}
                            <span className="font-medium text-fg-muted tabular">
                              <Money value={metrics.remaining} />
                            </span>
                          </>
                        )}
                      </span>
                      {metrics.requiredPerMonth !== null && !metrics.done ? (
                        <span className="tabular">
                          ≈ <Money value={metrics.requiredPerMonth} />/mes
                        </span>
                      ) : (
                        <span className="tabular">
                          Meta <Money value={metrics.effectiveTarget} />
                        </span>
                      )}
                    </div>

                    {metrics.thisMonthContributed > 0 ? (
                      <p className="mt-1 text-[10.5px] text-positive tabular">
                        +<Money value={metrics.thisMonthContributed} /> aportado este mes
                      </p>
                    ) : null}

                    <div className="mt-auto flex items-center gap-2 pt-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1"
                        onClick={() => openContribute(row)}
                      >
                        <Icon name="HandCoins" className="size-3.5" />
                        {linkedAcc ? 'Aportar / traspasar' : 'Aportar'}
                      </Button>
                      {contributions.length > 0 ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setExpandedHistory((prev) => (prev === goal.id ? null : goal.id))
                          }
                          title="Ver historial de aportaciones"
                        >
                          <Icon name="History" className="size-3.5" />
                          {contributions.length}
                        </Button>
                      ) : null}
                    </div>

                    {historyOpen && contributions.length > 0 ? (
                      <div className="mt-3 border-t border-line/70 pt-2.5">
                        <p className="mb-1.5 text-[10px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
                          Últimos movimientos
                        </p>
                        <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                          {contributions.slice(0, 8).map((entry) => (
                            <li
                              key={entry.id}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="min-w-0 truncate text-fg-subtle">
                                {formatDate(entry.date, 'short')}
                                {entry.note ? ` · ${entry.note}` : ''}
                              </span>
                              <span
                                className={cn(
                                  'shrink-0 font-medium tabular',
                                  entry.amount >= 0 ? 'text-positive' : 'text-negative',
                                )}
                              >
                                <Money value={entry.amount} sign />
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </Panel>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal crear / editar objetivo */}
      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar objetivo' : 'Nuevo objetivo'}
        description="Puedes vincularlo a una cuenta real o calcularlo automáticamente según tus gastos."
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
        <div className="space-y-3.5">
          <Field label="Nombre" htmlFor="goal-name">
            <Input
              id="goal-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Colchón de seguridad"
            />
          </Field>

          <div className="space-y-2 rounded-xl border border-line bg-surface-2/50 p-3">
            <p className="text-[11px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
              Tipo de meta
            </p>
            <Segmented
              className="w-full"
              value={form.mode}
              onChange={(mode) => setForm({ ...form, mode })}
              options={[
                { value: 'fixed', label: 'Importe fijo' },
                { value: 'emergency', label: 'Meses de gasto (emergencia)' },
              ]}
            />

            {form.mode === 'fixed' ? (
              <Field label="Importe objetivo" htmlFor="goal-target">
                <Input
                  id="goal-target"
                  value={form.target}
                  onChange={(event) => setForm({ ...form, target: event.target.value })}
                  inputMode="decimal"
                  placeholder="5000"
                />
              </Field>
            ) : (
              <div className="space-y-2">
                <Field
                  label="Meses de gasto a cubrir"
                  htmlFor="goal-emergency-months"
                  hint={
                    avgExpense > 0
                      ? `Tu gasto medio (6m) es ${format(avgExpense)}/mes → objetivo actual ${format(
                          avgExpense * (Number(form.emergencyMonths) || 0),
                        )}`
                      : 'Aún no hay gastos históricos para calcular el promedio.'
                  }
                >
                  <div className="flex items-center gap-2">
                    {[3, 6, 9, 12].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setForm({ ...form, emergencyMonths: String(m) })}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors',
                          Number(form.emergencyMonths) === m
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface text-fg-subtle hover:text-fg',
                        )}
                      >
                        {m} meses
                      </button>
                    ))}
                  </div>
                </Field>
                {avgExpense <= 0 ? (
                  <Field label="Importe de respaldo" htmlFor="goal-fallback-target">
                    <Input
                      id="goal-fallback-target"
                      value={form.target}
                      onChange={(event) => setForm({ ...form, target: event.target.value })}
                      inputMode="decimal"
                      placeholder="10000"
                    />
                  </Field>
                ) : null}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-surface-2/50 p-3">
            <p className="text-[11px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
              Origen del ahorro
            </p>
            <Segmented
              className="w-full"
              value={form.source}
              onChange={(source) => setForm({ ...form, source })}
              options={[
                { value: 'manual', label: 'Seguimiento manual' },
                { value: 'linked', label: 'Saldo real de una cuenta' },
              ]}
            />

            {form.source === 'linked' ? (
              <Field
                label="Cuenta vinculada"
                htmlFor="goal-linked-account"
                hint="El progreso sube automáticamente con los traspasos e intereses de esa cuenta."
              >
                <Select
                  id="goal-linked-account"
                  value={form.linkedAccountId}
                  onChange={(event) => setForm({ ...form, linkedAccountId: event.target.value })}
                >
                  {assetAccounts.length === 0 ? (
                    <option value="">No hay cuentas de activo</option>
                  ) : (
                    assetAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({format(balances[acc.id] ?? 0)})
                      </option>
                    ))
                  )}
                </Select>
              </Field>
            ) : (
              <Field label="Ya ahorrado" htmlFor="goal-saved">
                <Input
                  id="goal-saved"
                  value={form.saved}
                  onChange={(event) => setForm({ ...form, saved: event.target.value })}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fecha límite" htmlFor="goal-deadline" hint="Opcional">
              <Input
                id="goal-deadline"
                type="date"
                lang="es-ES"
                value={form.deadline}
                onChange={(event) => setForm({ ...form, deadline: event.target.value })}
              />
            </Field>
            <div className="flex items-end pb-1">
              <Toggle
                checked={form.pinned}
                onChange={(pinned) => setForm({ ...form, pinned })}
                label="Destacar en inicio"
              />
            </div>
          </div>

          <Field label="Icono">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {ICON_CHOICES.slice(0, 18).map((iconName) => (
                <button
                  key={iconName}
                  type="button"
                  onClick={() => setForm({ ...form, icon: iconName })}
                  aria-label={`Icono ${iconName}`}
                  className={cn(
                    'flex size-8 items-center justify-center rounded-lg border transition-colors',
                    form.icon === iconName
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-2 text-fg-subtle hover:text-fg',
                  )}
                >
                  <Icon name={iconName} className="size-4" />
                </button>
              ))}
            </div>
          </Field>

          <Field label="Color">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {CATEGORY_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setForm({ ...form, color })}
                  aria-label={`Color ${color}`}
                  className={cn(
                    'size-6 rounded-md border-2 transition-transform hover:scale-110',
                    form.color === color ? 'border-fg' : 'border-transparent',
                  )}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </Field>

          {error ? (
            <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12.5px] text-negative">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>

      {/* Modal aportar / transferir */}
      <Modal
        open={!!contributing}
        onClose={() => setContributing(null)}
        title="Aportar al objetivo"
        description={contributing?.goal.name}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setContributing(null)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={confirmContribution}>
              Aplicar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Importe" htmlFor="goal-amount" hint="Usa un número negativo para retirar.">
            <Input
              id="goal-amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="100"
              autoFocus
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {[50, 100, 250, 500].map((preset) => (
              <Button key={preset} variant="subtle" size="sm" onClick={() => setAmount(String(preset))}>
                +<Money value={preset} />
              </Button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fecha" htmlFor="goal-contrib-date">
              <Input
                id="goal-contrib-date"
                type="date"
                lang="es-ES"
                value={contribDate}
                onChange={(e) => setContribDate(e.target.value)}
              />
            </Field>
            <Field label="Nota" htmlFor="goal-contrib-note">
              <Input
                id="goal-contrib-note"
                value={contribNote}
                onChange={(e) => setContribNote(e.target.value)}
                placeholder="Opcional"
              />
            </Field>
          </div>

          {assetAccounts.length >= 2 ? (
            <div className="space-y-2.5 rounded-xl border border-line bg-surface-2/60 p-3">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={withTransfer}
                  onChange={(e) => setWithTransfer(e.target.checked)}
                  className="mt-0.5 size-3.5 cursor-pointer accent-[var(--accent)]"
                />
                <span>
                  <span className="block text-[12.5px] font-medium text-fg">
                    Registrar transferencia entre cuentas
                  </span>
                  <span className="block text-[11px] text-fg-subtle">
                    Mueve el saldo real entre tus cuentas al mismo tiempo.
                  </span>
                </span>
              </label>

              {withTransfer ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Desde" htmlFor="goal-tx-from">
                    <Select
                      id="goal-tx-from"
                      value={fromAccountId}
                      onChange={(e) => setFromAccountId(e.target.value)}
                    >
                      {assetAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Hacia" htmlFor="goal-tx-to">
                    <Select
                      id="goal-tx-to"
                      value={toAccountId}
                      onChange={(e) => setToAccountId(e.target.value)}
                    >
                      {assetAccounts
                        .filter((acc) => acc.id !== fromAccountId)
                        .map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                </div>
              ) : null}
            </div>
          ) : null}

          {contributing ? (
            <p className="text-[11.5px] text-fg-subtle">
              Progreso actual: <Money value={contributing.metrics.effectiveSaved} /> de{' '}
              <Money value={contributing.metrics.effectiveTarget} />
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
