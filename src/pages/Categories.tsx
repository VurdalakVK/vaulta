import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import type { Category, CategoryKind } from '@/lib/types';
import { CATEGORY_COLORS } from '@/lib/accountMeta';
import { monthKeyOf } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState, SectionTitle } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon, ICON_CHOICES } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { useToast } from '@/components/ui/Toast';
import { monthTransactions } from '@/lib/analytics';
import { INTEREST_CATEGORY_ID, interestForMonth } from '@/lib/interest';
import { cn } from '@/lib/utils';

export function CategoriesPage() {
  const { state, addCategory, updateCategory, deleteCategory } = useStore();
  const { notify } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState({
    name: '',
    kind: 'expense' as CategoryKind,
    icon: 'Tag',
    color: CATEGORY_COLORS[0],
    budget: '',
  });
  const [error, setError] = useState('');

  const month = monthKeyOf(new Date());

  const stats = useMemo(() => {
    const txs = monthTransactions(state, month);
    const kindOf = new Map(state.categories.map((category) => [category.id, category.kind]));
    const map = new Map<string, { total: number; count: number; allCount: number }>();
    for (const tx of state.transactions) {
      const id = tx.categoryId ?? '';
      const entry = map.get(id) ?? { total: 0, count: 0, allCount: 0 };
      entry.allCount += 1;
      map.set(id, entry);
    }
    for (const tx of txs) {
      if (!tx.categoryId) continue;
      // Only count movements in the direction the category represents, so an
      // income booked against an expense category never shows up as spending.
      const kind = kindOf.get(tx.categoryId);
      const entry = map.get(tx.categoryId) ?? { total: 0, count: 0, allCount: 0 };
      if (kind === 'income' && tx.type === 'income') entry.total += tx.amount;
      if (kind === 'expense' && tx.type === 'expense') entry.total += tx.amount;
      entry.count += 1;
      map.set(tx.categoryId, entry);
    }
    // Los intereses no tienen fila de movimiento: se suman a su categoría.
    const interest = interestForMonth(state, month);
    if (interest > 0) {
      const entry = map.get(INTEREST_CATEGORY_ID) ?? { total: 0, count: 0, allCount: 0 };
      entry.total += interest;
      map.set(INTEREST_CATEGORY_ID, entry);
    }
    return map;
  }, [state, month]);

  const openNew = (kind: CategoryKind) => {
    setEditing(null);
    setForm({ name: '', kind, icon: kind === 'income' ? 'Briefcase' : 'Tag', color: CATEGORY_COLORS[0], budget: '' });
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setForm({
      name: category.name,
      kind: category.kind,
      icon: category.icon,
      color: category.color,
      budget: category.budget ? String(category.budget) : '',
    });
    setError('');
    setDialogOpen(true);
  };

  const submit = () => {
    if (!form.name.trim()) {
      setError('La categoría necesita un nombre.');
      return;
    }
    const budget = Number(form.budget.replace(',', '.')) || undefined;
    const payload = {
      name: form.name.trim(),
      kind: form.kind,
      icon: form.icon,
      color: form.color,
      budget: form.kind === 'expense' ? budget : undefined,
    };
    if (editing) {
      updateCategory(editing.id, payload);
      notify('Categoría actualizada');
    } else {
      addCategory(payload);
      notify('Categoría creada');
    }
    setDialogOpen(false);
  };

  const sections: Array<{ kind: CategoryKind; title: string; description: string }> = [
    { kind: 'expense', title: 'Gastos', description: 'Categorías que restan de tu presupuesto' },
    { kind: 'income', title: 'Ingresos', description: 'De dónde viene el dinero' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Organización"
        title="Categorías"
        description="Define tu propio árbol de categorías con icono, color y límite mensual."
        actions={
          <Button variant="primary" size="md" onClick={() => openNew('expense')}>
            <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
            Nueva categoría
          </Button>
        }
      />

      {sections.map((section) => {
        const items = state.categories.filter((category) => category.kind === section.kind);
        return (
          <section key={section.kind}>
            <SectionTitle
              action={
                <Button variant="ghost" size="sm" onClick={() => openNew(section.kind)}>
                  <Icon name="Plus" className="size-3" />
                  Añadir
                </Button>
              }
            >
              {section.title} · {items.length}
            </SectionTitle>
            {items.length === 0 ? (
              <Panel>
                <EmptyState
                  icon={<Icon name="FolderTree" className="size-5" />}
                  title={`Sin categorías de ${section.title.toLowerCase()}`}
                  description={section.description}
                  action={
                    <Button variant="secondary" size="sm" onClick={() => openNew(section.kind)}>
                      Crear una
                    </Button>
                  }
                />
              </Panel>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((category) => {
                  const stat = stats.get(category.id);
                  const count = stat?.allCount ?? 0;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => openEdit(category)}
                      className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left shadow-card transition-colors hover:border-line-strong hover:bg-surface-hover/40"
                    >
                      <span
                        className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border"
                        style={{
                          backgroundColor: `${category.color}16`,
                          borderColor: `${category.color}2e`,
                          color: category.color,
                        }}
                      >
                        <Icon name={category.icon} className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-fg">{category.name}</p>
                        <p className="truncate text-[11px] text-fg-subtle">
                          {category.id === INTEREST_CATEGORY_ID
                            ? 'intereses automáticos'
                            : count === 1
                              ? '1 movimiento'
                              : `${count} movimientos`}
                          {category.budget ? (
                            <>
                              {' · '}límite <Money value={category.budget} />
                            </>
                          ) : category.kind === 'expense' ? (
                            ' · sin límite'
                          ) : (
                            ''
                          )}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={cn(
                            'text-[12.5px] font-medium tabular',
                            category.kind === 'income' ? 'text-positive' : 'text-fg',
                          )}
                        >
                          <Money value={stat?.total ?? 0} />
                        </p>
                        <p className="text-[10px] text-fg-subtle">este mes</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar categoría' : 'Nueva categoría'}
        footer={
          <>
            {editing ? (
              <Button
                variant="ghost"
                size="md"
                className="mr-auto text-negative hover:bg-negative-soft hover:text-negative"
                onClick={() => {
                  deleteCategory(editing.id);
                  notify('Categoría eliminada, sus movimientos quedan sin categoría', 'info');
                  setDialogOpen(false);
                }}
              >
                Eliminar
              </Button>
            ) : null}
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
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre" htmlFor="category-name">
              <Input
                id="category-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Restaurantes"
              />
            </Field>
            <Field label="Tipo" htmlFor="category-kind">
              <Select
                id="category-kind"
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value as CategoryKind })}
              >
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
              </Select>
            </Field>
          </div>

          {form.kind === 'expense' ? (
            <Field label="Límite mensual" htmlFor="category-budget" hint="Opcional. Se usa en Presupuestos.">
              <Input
                id="category-budget"
                value={form.budget}
                onChange={(event) => setForm({ ...form, budget: event.target.value })}
                inputMode="decimal"
                placeholder="Sin límite"
              />
            </Field>
          ) : null}

          <Field label="Icono" htmlFor="category-icon">
            <div className="grid grid-cols-8 gap-1.5 pt-1">
              {ICON_CHOICES.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  onClick={() => setForm({ ...form, icon })}
                  aria-label={icon}
                  className={cn(
                    'flex aspect-square items-center justify-center rounded-lg border transition-colors',
                    form.icon === icon
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-2 text-fg-subtle hover:text-fg',
                  )}
                >
                  <Icon name={icon} className="size-4" />
                </button>
              ))}
            </div>
          </Field>

          <Field label="Color" htmlFor="category-color">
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

          <div className="flex items-center gap-2.5 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
            <span
              className="flex size-8 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: `${form.color}16`,
                borderColor: `${form.color}2e`,
                color: form.color,
              }}
            >
              <Icon name={form.icon} className="size-4" />
            </span>
            <div>
              <p className="text-[12.5px] font-medium text-fg">{form.name || 'Tu categoría'}</p>
              <p className="text-[11px] text-fg-subtle">Así se verá en tus movimientos</p>
            </div>
          </div>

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
