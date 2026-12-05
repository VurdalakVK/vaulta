import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import type { SavingsGoal } from '@/lib/types';
import { CATEGORY_COLORS } from '@/lib/accountMeta';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { formatPercent } from '@/lib/format';

function monthsUntil(deadline?: string) {
  if (!deadline) return null;
  const now = new Date();
  const target = new Date(`${deadline}T00:00:00`);
  const months =
    (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth());
  return Math.max(1, months);
}

export function GoalsPage() {
  const { state, addGoal, updateGoal, deleteGoal, contributeGoal } = useStore();
  const { notify } = useToast();
  const { format } = useMoney();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SavingsGoal | null>(null);
  const [form, setForm] = useState({ name: '', target: '', saved: '', deadline: '', color: CATEGORY_COLORS[0] });
  const [error, setError] = useState('');

  const [contributing, setContributing] = useState<SavingsGoal | null>(null);
  const [amount, setAmount] = useState('');

  const totals = useMemo(() => {
    const saved = state.goals.reduce((acc, goal) => acc + goal.saved, 0);
    const target = state.goals.reduce((acc, goal) => acc + goal.target, 0);
    return { saved, target, progress: target > 0 ? (saved / target) * 100 : 0 };
  }, [state.goals]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: '', target: '', saved: '', deadline: '', color: CATEGORY_COLORS[0] });
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (goal: SavingsGoal) => {
    setEditing(goal);
    setForm({
      name: goal.name,
      target: String(goal.target),
      saved: String(goal.saved),
      deadline: goal.deadline ?? '',
      color: goal.color,
    });
    setError('');
    setDialogOpen(true);
  };

  const submit = () => {
    const target = Number(form.target.replace(',', '.'));
    const saved = Number(form.saved.replace(',', '.')) || 0;
    if (!form.name.trim()) {
      setError('Ponle un nombre al objetivo.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setError('El importe objetivo debe ser mayor que cero.');
      return;
    }
    const payload = {
      name: form.name.trim(),
      target,
      saved,
      deadline: form.deadline || undefined,
      color: form.color,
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
    contributeGoal(contributing.id, value);
    notify(value > 0 ? 'Aportación registrada' : 'Retiro registrado');
    setContributing(null);
    setAmount('');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Patrimonio"
        title="Objetivos de ahorro"
        description="Define metas concretas y observa cuánto te falta mes a mes."
        actions={
          <Button variant="primary" size="md" onClick={openNew}>
            <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
            Nuevo objetivo
          </Button>
        }
      />

      {state.goals.length > 0 ? (
        <Panel className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">
                Ahorro acumulado
              </p>
              <p className="mt-1 text-[26px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
                <Money value={totals.saved} />
                <span className="ml-1.5 text-[13px] font-normal text-fg-subtle">
                  de {format(totals.target)}
                </span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-[26px] leading-none font-semibold tracking-[-0.025em] text-accent tabular">
                {formatPercent(totals.progress, 0)}
              </p>
              <p className="mt-1 text-[11px] text-fg-subtle">del total de tus metas</p>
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

      {state.goals.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="PiggyBank" className="size-5" />}
            title="Sin objetivos todavía"
            description="Un colchón de seguridad, un viaje, un portátil nuevo… ponle nombre y fecha."
            action={
              <Button variant="primary" size="sm" onClick={openNew}>
                Crear objetivo
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {state.goals.map((goal) => {
            const progress = Math.min(100, (goal.saved / goal.target) * 100);
            const remaining = Math.max(0, goal.target - goal.saved);
            const months = monthsUntil(goal.deadline);
            const perMonth = months ? remaining / months : null;
            const done = progress >= 100;

            return (
              <Panel key={goal.id} className="group relative overflow-hidden p-4">
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-70"
                  style={{ background: `linear-gradient(90deg, transparent, ${goal.color}, transparent)` }}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-medium text-fg">{goal.name}</p>
                    <p className="mt-0.5 text-[11px] text-fg-subtle">
                      {goal.deadline
                        ? `Fecha límite ${new Date(`${goal.deadline}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}`
                        : 'Sin fecha límite'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEdit(goal)}
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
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
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-negative-soft hover:text-negative"
                      aria-label={`Eliminar ${goal.name}`}
                    >
                      <Icon name="Trash2" className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex items-end justify-between gap-2">
                  <p className="text-[19px] leading-none font-semibold tracking-[-0.02em] text-fg tabular">
                    <Money value={goal.saved} />
                  </p>
                  <span
                    className={cn('text-[12px] font-medium tabular', done ? 'text-positive' : 'text-fg-muted')}
                  >
                    {done ? '¡Completado!' : formatPercent(progress, 0)}
                  </span>
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${progress}%`, backgroundColor: goal.color }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-[10.5px] text-fg-subtle">
                  <span>
                    Faltan <span className="font-medium text-fg-muted tabular"><Money value={remaining} /></span>
                  </span>
                  {perMonth !== null && !done ? (
                    <span className="tabular">
                      ≈ <Money value={perMonth} />/mes
                    </span>
                  ) : (
                    <span>Objetivo <Money value={goal.target} /></span>
                  )}
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3 w-full"
                  onClick={() => {
                    setContributing(goal);
                    setAmount('');
                  }}
                >
                  <Icon name="HandCoins" className="size-3.5" />
                  Aportar
                </Button>
              </Panel>
            );
          })}
        </div>
      )}

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar objetivo' : 'Nuevo objetivo'}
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
          <Field label="Nombre" htmlFor="goal-name">
            <Input
              id="goal-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Colchón de seguridad"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Importe objetivo" htmlFor="goal-target">
              <Input
                id="goal-target"
                value={form.target}
                onChange={(event) => setForm({ ...form, target: event.target.value })}
                inputMode="decimal"
                placeholder="5000"
              />
            </Field>
            <Field label="Ya ahorrado" htmlFor="goal-saved">
              <Input
                id="goal-saved"
                value={form.saved}
                onChange={(event) => setForm({ ...form, saved: event.target.value })}
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
            <Field label="Fecha límite" htmlFor="goal-deadline" hint="Opcional">
              <Input
                id="goal-deadline"
                type="date"
                lang="es-ES"
                value={form.deadline}
                onChange={(event) => setForm({ ...form, deadline: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Color" htmlFor="goal-color">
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

      <Modal
        open={!!contributing}
        onClose={() => setContributing(null)}
        title="Aportar al objetivo"
        description={contributing?.name}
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
          <div className="flex gap-2">
            {[50, 100, 250, 500].map((preset) => (
              <Button key={preset} variant="subtle" size="sm" onClick={() => setAmount(String(preset))}>
                +<Money value={preset} />
              </Button>
            ))}
          </div>
          {contributing ? (
            <p className="text-[11.5px] text-fg-subtle">
              Actualmente ahorrado: <Money value={contributing.saved} /> de{' '}
              <Money value={contributing.target} />
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
