import { useEffect, useMemo, useState } from 'react';
import { useStore, useLookups } from '@/lib/store';
import type { RecurringFrequency, RecurringItem, TransactionType } from '@/lib/types';
import {
  FREQUENCY_OPTIONS,
  daysUntil,
  frequencyLabel,
  frequencyShort,
  monthlyEquivalent,
  recurringSummary,
} from '@/lib/recurring';
import { formatDate, toISO } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Segmented, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Badge } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type TypeFilter = 'all' | 'expense' | 'income' | 'transfer' | 'paused';

export function RecurringPage() {
  const {
    state,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    postRecurring,
    skipRecurring,
    postDueRecurring,
  } = useStore();
  const { accounts, categories } = useLookups();
  const { notify } = useToast();

  const today = toISO(new Date());
  const summary = useMemo(() => recurringSummary(state.recurring, today), [state.recurring, today]);

  const [filter, setFilter] = useState<TypeFilter>('all');
  const [query, setQuery] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringItem | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.recurring
      .filter((item) => {
        if (filter === 'paused') return !item.active;
        if (filter !== 'all' && (!item.active || item.type !== filter)) return false;
        if (!q) return true;
        return `${item.name} ${item.merchant} ${item.notes ?? ''}`.toLowerCase().includes(q);
      })
      .slice()
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0;
      });
  }, [state.recurring, filter, query]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Automatización"
        title="Recurrentes y suscripciones"
        description="Controla tus gastos fijos, suscripciones e ingresos periódicos y regístralos en un clic."
        actions={
          <>
            {summary.dueCount > 0 ? (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  const count = postDueRecurring();
                  if (count > 0) notify(`${count} movimientos recurrentes registrados`);
                }}
              >
                <Icon name="CheckCircle2" className="size-3.5 text-positive" />
                Registrar vencidos ({summary.dueCount})
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Nueva recurrente
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Gastos fijos / mes"
          value={<Money value={summary.monthlyExpense} decimals />}
          hint="equivalente mensual activo"
          icon="Repeat"
          tone="negative"
        />
        <KpiCard
          label="Ingresos fijos / mes"
          value={<Money value={summary.monthlyIncome} decimals />}
          hint="equivalente mensual activo"
          icon="ArrowDownRight"
          tone="positive"
        />
        <KpiCard
          label="Balance fijo / mes"
          value={<Money value={summary.monthlyNet} decimals sign />}
          hint={
            summary.monthlyTransfer > 0 ? (
              <>
                +<Money value={summary.monthlyTransfer} /> en traspasos
              </>
            ) : (
              'ingresos menos gastos fijos'
            )
          }
          icon="Scale"
        />
        <KpiCard
          label="Por registrar hoy"
          value={String(summary.dueCount)}
          hint={
            summary.dueCount > 0 ? (
              <>
                <Money value={summary.dueExpenseTotal} decimals /> en gastos vencidos
              </>
            ) : (
              'todo al día'
            )
          }
          icon="Calendar"
          tone={summary.dueCount > 0 ? 'accent' : 'neutral'}
        />
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `Todos (${state.recurring.length})` },
              { value: 'expense', label: 'Gastos' },
              { value: 'income', label: 'Ingresos' },
              { value: 'transfer', label: 'Traspasos' },
              { value: 'paused', label: 'Pausados' },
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
              placeholder="Buscar suscripción o gasto fijo…"
              className="pl-8"
            />
          </div>
        </div>

        {state.recurring.length === 0 ? (
          <EmptyState
            icon={<Icon name="Repeat" className="size-5" />}
            title="Sin movimientos recurrentes"
            description="Añade tu nómina, alquiler o suscripciones para llevar el control de tus compromisos fijos."
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
              >
                Añadir recurrente
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Icon name="ListFilter" className="size-5" />}
            title="Nada coincide con este filtro"
            description="Prueba otro tipo o limpia la búsqueda."
          />
        ) : (
          <div className="divide-y divide-line/70">
            {filtered.map((item) => {
              const category = item.categoryId ? categories.get(item.categoryId) : null;
              const account = accounts.get(item.accountId);
              const target = item.transferAccountId ? accounts.get(item.transferAccountId) : null;
              const linkedGoal = item.goalId
                ? state.goals.find((goal) => goal.id === item.goalId) ?? null
                : null;
              const color = item.type === 'transfer' ? '#8b8f9a' : category?.color ?? '#8272ff';
              const delta = daysUntil(item.nextDate, today);
              const isDue = item.active && delta <= 0;
              const monthlyEq = monthlyEquivalent(item.amount, item.frequency);

              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-surface-hover/40 sm:flex-row sm:items-center',
                    !item.active && 'opacity-60',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className="flex size-8.5 shrink-0 items-center justify-center rounded-[9px] border"
                      style={{
                        backgroundColor: `${color}17`,
                        borderColor: `${color}2b`,
                        color,
                      }}
                    >
                      <Icon
                        name={item.type === 'transfer' ? 'ArrowLeftRight' : category?.icon ?? 'Repeat'}
                        className="size-4"
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-medium text-fg">{item.name}</p>
                        <Badge tone="neutral">{frequencyLabel(item.frequency)}</Badge>
                        {linkedGoal ? (
                          <Badge tone="accent">Meta: {linkedGoal.name}</Badge>
                        ) : null}
                        {!item.active ? (
                          <Badge tone="warning">Pausado</Badge>
                        ) : delta < 0 ? (
                          <Badge tone="warning">Vencido ({Math.abs(delta)}d)</Badge>
                        ) : delta === 0 ? (
                          <Badge tone="accent">Toca hoy</Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-fg-subtle">
                        <span>{item.merchant}</span>
                        {account ? (
                          <>
                            <span>·</span>
                            <span>
                              {account.name}
                              {item.type === 'transfer' && target ? ` → ${target.name}` : ''}
                            </span>
                          </>
                        ) : null}
                        {category ? (
                          <>
                            <span>·</span>
                            <span>{category.name}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p
                        className={cn(
                          'text-[13.5px] font-semibold tabular',
                          item.type === 'income'
                            ? 'text-positive'
                            : item.type === 'transfer'
                              ? 'text-fg-muted'
                              : 'text-fg',
                        )}
                      >
                        {item.type === 'income' ? '+' : item.type === 'expense' ? '−' : ''}
                        <Money value={item.amount} decimals />
                        <span className="text-[11px] font-normal text-fg-subtle">
                          /{frequencyShort(item.frequency)}
                        </span>
                      </p>
                      <p className="text-[11px] text-fg-subtle tabular">
                        Próx. {formatDate(item.nextDate, 'medium')}
                        {item.frequency !== 'monthly' ? (
                          <>
                            {' '}
                            · <Money value={monthlyEq} />/mes
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        variant={isDue ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => {
                          postRecurring(item.id);
                          notify(`"${item.name}" registrado en transacciones`);
                        }}
                        title="Registrar este movimiento ahora y avanzar al siguiente periodo"
                      >
                        <Icon name="Check" className="size-3.5" />
                        Registrar
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          skipRecurring(item.id);
                          notify('Siguiente fecha pospuesta', 'info');
                        }}
                        className="flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-hover hover:text-fg"
                        title="Saltar este periodo sin registrar movimiento"
                        aria-label={`Saltar periodo de ${item.name}`}
                      >
                        <Icon name="ArrowRight" className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRecurring(item.id, { active: !item.active })}
                        className="flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-hover hover:text-fg"
                        title={item.active ? 'Pausar' : 'Reanudar'}
                        aria-label={item.active ? `Pausar ${item.name}` : `Reanudar ${item.name}`}
                      >
                        <Icon name={item.active ? 'Ban' : 'Repeat'} className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(item);
                          setDialogOpen(true);
                        }}
                        className="flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-hover hover:text-fg"
                        aria-label={`Editar ${item.name}`}
                      >
                        <Icon name="Pencil" className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <RecurringDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        item={editing}
        onSave={(payload) => {
          if (editing) {
            updateRecurring(editing.id, payload);
            notify('Recurrente actualizada');
          } else {
            addRecurring(payload);
            notify('Recurrente creada');
          }
          setDialogOpen(false);
          setEditing(null);
        }}
        onDelete={() => {
          if (!editing) return;
          deleteRecurring(editing.id);
          notify('Recurrente eliminada', 'info');
          setDialogOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function KpiCard({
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
  tone?: 'neutral' | 'positive' | 'negative' | 'accent';
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-positive'
      : tone === 'negative'
        ? 'text-negative'
        : tone === 'accent'
          ? 'text-accent'
          : 'text-fg';
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">
          {label}
        </p>
        <Icon name={icon} className="size-3.5 text-fg-subtle" />
      </div>
      <p className={cn('mt-1.5 text-[21px] leading-none font-semibold tracking-[-0.025em] tabular', toneClass)}>
        {value}
      </p>
      <p className="mt-1.5 truncate text-[11px] text-fg-subtle">{hint}</p>
    </div>
  );
}

function RecurringDialog({
  open,
  onClose,
  item,
  onSave,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  item: RecurringItem | null;
  onSave: (payload: Omit<RecurringItem, 'id'>) => void;
  onDelete: () => void;
}) {
  const { state } = useStore();
  const [name, setName] = useState('');
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<TransactionType>('expense');
  const [accountId, setAccountId] = useState('');
  const [transferAccountId, setTransferAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [nextDate, setNextDate] = useState(toISO(new Date()));
  const [goalId, setGoalId] = useState('');
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (item) {
      setName(item.name);
      setMerchant(item.merchant);
      setAmount(String(item.amount));
      setType(item.type);
      setAccountId(item.accountId);
      setTransferAccountId(item.transferAccountId ?? '');
      setCategoryId(item.categoryId ?? '');
      setFrequency(item.frequency);
      setNextDate(item.nextDate);
      setGoalId(item.goalId ?? '');
      setNotes(item.notes ?? '');
      setActive(item.active);
    } else {
      setName('');
      setMerchant('');
      setAmount('');
      setType('expense');
      setAccountId(state.accounts[0]?.id ?? '');
      setTransferAccountId(state.accounts[1]?.id ?? '');
      setCategoryId('');
      setFrequency('monthly');
      setNextDate(toISO(new Date()));
      setGoalId('');
      setNotes('');
      setActive(true);
    }
    setError('');
  }, [open, item, state.accounts]);

  const categories = useMemo(
    () =>
      state.categories.filter((c) => (type === 'income' ? c.kind === 'income' : c.kind === 'expense')),
    [state.categories, type],
  );

  const submit = () => {
    const numeric = Number(amount.replace(',', '.'));
    if (!name.trim()) {
      setError('Ponle un nombre para identificarlo.');
      return;
    }
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Introduce un importe mayor que cero.');
      return;
    }
    if (!accountId) {
      setError('Selecciona una cuenta.');
      return;
    }
    if (type === 'transfer' && (!transferAccountId || transferAccountId === accountId)) {
      setError('Elige una cuenta de destino distinta.');
      return;
    }
    onSave({
      name: name.trim(),
      merchant: merchant.trim() || name.trim(),
      amount: numeric,
      type,
      accountId,
      transferAccountId: type === 'transfer' ? transferAccountId : undefined,
      categoryId: type === 'transfer' ? null : categoryId || null,
      frequency,
      nextDate,
      lastPostedDate: item?.lastPostedDate,
      goalId: type !== 'expense' && goalId ? goalId : null,
      active,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? 'Editar recurrente' : 'Nueva recurrente'}
      description="Se usa para proyectar tus gastos fijos y generar movimientos en un clic."
      footer={
        <>
          {item ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              className="mr-auto text-negative hover:bg-negative-soft hover:text-negative"
            >
              Eliminar
            </Button>
          ) : null}
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="md" onClick={submit}>
            {item ? 'Guardar cambios' : 'Crear recurrente'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Segmented
          className="w-full"
          value={type}
          onChange={(next) => {
            setType(next);
            setCategoryId('');
          }}
          options={[
            { value: 'expense', label: 'Gasto' },
            { value: 'income', label: 'Ingreso' },
            { value: 'transfer', label: 'Traspaso' },
          ]}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre" htmlFor="rec-name">
            <Input
              id="rec-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Netflix, Alquiler, Nómina…"
            />
          </Field>
          <Field label="Importe" htmlFor="rec-amount">
            <Input
              id="rec-amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="0,00"
            />
          </Field>
          <Field label="Comercio o entidad" htmlFor="rec-merchant">
            <Input
              id="rec-merchant"
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
              placeholder="Opcional"
            />
          </Field>
          <Field label="Frecuencia" htmlFor="rec-freq">
            <Select
              id="rec-freq"
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as RecurringFrequency)}
            >
              {FREQUENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Próxima fecha" htmlFor="rec-date">
            <Input
              id="rec-date"
              type="date"
              lang="es-ES"
              value={nextDate}
              onChange={(event) => setNextDate(event.target.value)}
            />
          </Field>
          <Field label={type === 'transfer' ? 'Desde' : 'Cuenta'} htmlFor="rec-account">
            <Select
              id="rec-account"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {state.accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </Select>
          </Field>
          {type === 'transfer' ? (
            <Field label="Hacia" htmlFor="rec-target" className="sm:col-span-2">
              <Select
                id="rec-target"
                value={transferAccountId}
                onChange={(event) => setTransferAccountId(event.target.value)}
              >
                {state.accounts
                  .filter((acc) => acc.id !== accountId)
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : (
            <Field label="Categoría" htmlFor="rec-category" className="sm:col-span-2">
              <Select
                id="rec-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Sin categoría</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {type !== 'expense' && state.goals.length > 0 ? (
            <Field
              label="Sumar automáticamente a objetivo"
              htmlFor="rec-goal"
              className="sm:col-span-2"
              hint="Al registrar esta recurrente se añadirá al historial del objetivo."
            >
              <Select
                id="rec-goal"
                value={goalId}
                onChange={(event) => setGoalId(event.target.value)}
              >
                <option value="">Sin objetivo vinculado</option>
                {state.goals.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Notas" htmlFor="rec-notes" className="sm:col-span-2" hint="Opcional">
            <Textarea
              id="rec-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Referencia, día de cargo habitual…"
            />
          </Field>
        </div>

        {error ? (
          <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12.5px] text-negative">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
