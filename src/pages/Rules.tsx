import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import type { Rule } from '@/lib/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Badge, CategoryDot } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

const FIELD_LABEL = { description: 'Descripción', merchant: 'Comercio' } as const;
const MATCH_LABEL = { contains: 'contiene', startsWith: 'empieza por', equals: 'es exactamente' } as const;

export function RulesPage() {
  const { state, addRule, updateRule, deleteRule, applyRules } = useStore();
  const { notify } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [form, setForm] = useState({
    name: '',
    field: 'description' as Rule['field'],
    match: 'contains' as Rule['match'],
    pattern: '',
    categoryId: '',
    enabled: true,
  });
  const [error, setError] = useState('');

  const categories = state.categories;

  const previewCount = useMemo(() => {
    if (!form.pattern.trim()) return 0;
    const needle = form.pattern.trim().toLowerCase();
    return state.transactions.filter((tx) => {
      if (tx.categoryId || tx.type === 'transfer') return false;
      const haystack = (form.field === 'merchant' ? tx.merchant : tx.description).toLowerCase();
      if (form.match === 'equals') return haystack === needle;
      if (form.match === 'startsWith') return haystack.startsWith(needle);
      return haystack.includes(needle);
    }).length;
  }, [form.pattern, form.field, form.match, state.transactions]);

  const uncategorized = state.transactions.filter((tx) => !tx.categoryId && tx.type !== 'transfer').length;

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '',
      field: 'description',
      match: 'contains',
      pattern: '',
      categoryId: categories[0]?.id ?? '',
      enabled: true,
    });
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (rule: Rule) => {
    setEditing(rule);
    setForm({
      name: rule.name,
      field: rule.field,
      match: rule.match,
      pattern: rule.pattern,
      categoryId: rule.categoryId,
      enabled: rule.enabled,
    });
    setError('');
    setDialogOpen(true);
  };

  const submit = () => {
    if (!form.pattern.trim()) {
      setError('Escribe el texto que debe coincidir.');
      return;
    }
    if (!form.categoryId) {
      setError('Elige la categoría de destino.');
      return;
    }
    const payload = {
      name: form.name.trim() || `${FIELD_LABEL[form.field]} ${MATCH_LABEL[form.match]} "${form.pattern}"`,
      field: form.field,
      match: form.match,
      pattern: form.pattern.trim(),
      categoryId: form.categoryId,
      enabled: form.enabled,
    };
    if (editing) {
      updateRule(editing.id, payload);
      notify('Regla actualizada');
    } else {
      addRule(payload);
      notify('Regla creada');
    }
    setDialogOpen(false);
  };

  const runRules = () => {
    const changed = applyRules();
    notify(
      changed > 0 ? `${changed} movimientos categorizados` : 'No había movimientos que aplicar',
      changed > 0 ? 'success' : 'info',
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Automatización"
        title="Reglas de categorización"
        description="Cuando un movimiento coincide con el patrón, se categoriza solo. Se aplica al añadir movimientos nuevos."
        actions={
          <>
            <Button variant="secondary" size="md" onClick={runRules} disabled={uncategorized === 0}>
              <Icon name="Wand2" className="size-3.5" />
              Aplicar ahora
            </Button>
            <Button variant="primary" size="md" onClick={openNew}>
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Nueva regla
            </Button>
          </>
        }
      />

      <Panel className="flex items-start gap-3 p-4">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon name="Sparkles" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-fg">
            {uncategorized > 0
              ? `Tienes ${uncategorized} movimientos sin categoría`
              : 'Todo está categorizado'}
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-fg-muted">
            Las reglas se evalúan de arriba abajo y la primera que coincide gana. Puedes desactivarlas
            sin borrarlas.
          </p>
        </div>
      </Panel>

      {state.rules.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="Wand2" className="size-5" />}
            title="Sin reglas todavía"
            description="Ejemplo: si la descripción contiene «Netflix», categorizar como Suscripciones."
            action={
              <Button variant="primary" size="sm" onClick={openNew}>
                Crear regla
              </Button>
            }
          />
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          <div className="divide-y divide-line/60">
            {state.rules.map((rule) => {
              const category = state.categories.find((entry) => entry.id === rule.categoryId);
              return (
                <div
                  key={rule.id}
                  className={cn(
                    'group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover/50',
                    !rule.enabled && 'opacity-55',
                  )}
                >
                  <span
                    className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border"
                    style={{
                      backgroundColor: `${category?.color ?? '#6b7280'}16`,
                      borderColor: `${category?.color ?? '#6b7280'}2e`,
                      color: category?.color ?? '#6b7280',
                    }}
                  >
                    <Icon name={category?.icon ?? 'Tag'} className="size-4" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-fg">{rule.name}</p>
                    <p className="flex flex-wrap items-center gap-1 text-[11.5px] text-fg-subtle">
                      Si
                      <span className="rounded bg-surface-2 px-1 py-px font-mono text-[10.5px] text-fg-muted">
                        {FIELD_LABEL[rule.field]} {MATCH_LABEL[rule.match]}
                      </span>
                      <span className="truncate font-medium text-fg-muted">“{rule.pattern}”</span>
                      <Icon name="ArrowRight" className="size-2.5" />
                      <CategoryDot color={category?.color ?? '#6b7280'} />
                      <span className="text-fg-muted">{category?.name ?? 'Sin categoría'}</span>
                    </p>
                  </div>

                  <div className="hidden shrink-0 items-center gap-2 sm:flex">
                    <Badge tone="neutral">{rule.appliedCount} aplicados</Badge>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`Activar ${rule.name}`}
                    onClick={() => updateRule(rule.id, { enabled: !rule.enabled })}
                    className={cn(
                      'relative h-5 w-9 shrink-0 rounded-full transition-colors',
                      rule.enabled ? 'bg-accent' : 'bg-line-strong',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform',
                        rule.enabled && 'translate-x-4',
                      )}
                    />
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEdit(rule)}
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
                      aria-label={`Editar ${rule.name}`}
                    >
                      <Icon name="Pencil" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteRule(rule.id);
                        notify('Regla eliminada', 'info');
                      }}
                      className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-negative-soft hover:text-negative"
                      aria-label={`Eliminar ${rule.name}`}
                    >
                      <Icon name="Trash2" className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar regla' : 'Nueva regla'}
        description="Se aplica a movimientos nuevos y a los que aún no tienen categoría."
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={submit}>
              Guardar regla
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Nombre" htmlFor="rule-name" hint="Opcional, se genera solo si lo dejas vacío.">
            <Input
              id="rule-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Suscripciones de vídeo"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Campo" htmlFor="rule-field">
              <Select
                id="rule-field"
                value={form.field}
                onChange={(event) => setForm({ ...form, field: event.target.value as Rule['field'] })}
              >
                <option value="description">Descripción</option>
                <option value="merchant">Comercio</option>
              </Select>
            </Field>
            <Field label="Coincidencia" htmlFor="rule-match">
              <Select
                id="rule-match"
                value={form.match}
                onChange={(event) => setForm({ ...form, match: event.target.value as Rule['match'] })}
              >
                <option value="contains">Contiene</option>
                <option value="startsWith">Empieza por</option>
                <option value="equals">Es exactamente</option>
              </Select>
            </Field>
          </div>
          <Field label="Texto" htmlFor="rule-pattern">
            <Input
              id="rule-pattern"
              value={form.pattern}
              onChange={(event) => setForm({ ...form, pattern: event.target.value })}
              placeholder="Netflix"
            />
          </Field>
          <Field label="Categoría de destino" htmlFor="rule-category">
            <Select
              id="rule-category"
              value={form.categoryId}
              onChange={(event) => setForm({ ...form, categoryId: event.target.value })}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
            <p className="text-[11px] font-medium tracking-[0.03em] text-fg-subtle uppercase">Vista previa</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-fg-muted">
              Si <span className="text-fg">{FIELD_LABEL[form.field]}</span>{' '}
              <span className="text-fg">{MATCH_LABEL[form.match]}</span>{' '}
              <span className="font-medium text-fg">“{form.pattern || '…'}”</span> → categorizar como{' '}
              <span className="font-medium text-fg">
                {categories.find((category) => category.id === form.categoryId)?.name ?? '—'}
              </span>
              .
            </p>
            <p className="mt-1 text-[11.5px] text-fg-subtle">
              {previewCount > 0
                ? `Coincidiría con ${previewCount} movimientos sin categoría ahora mismo.`
                : 'Ningún movimiento sin categoría coincide por ahora.'}
            </p>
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
