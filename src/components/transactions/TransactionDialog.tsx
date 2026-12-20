import { useEffect, useMemo, useState } from 'react';
import type { Transaction, TransactionSplit } from '@/lib/types';
import { useStore } from '@/lib/store';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { Money } from '@/components/ui/Money';
import { toISO, formatDate, symbolFor } from '@/lib/format';
import { DEFAULT_CYCLE, FINANCING_OPTIONS, periodForDate } from '@/lib/statement';
import { cn, uid } from '@/lib/utils';

type DraftSplit = { id: string; categoryId: string; amount: string };

type DialogType = 'expense' | 'income' | 'transfer';

export function TransactionDialog({
  open,
  onClose,
  transaction,
  defaultType = 'expense',
  defaultAccountId,
  defaultTransferAccountId,
  defaultAmount,
  defaultDescription,
  defaultFinancingMonths = 0,
}: {
  open: boolean;
  onClose: () => void;
  transaction?: Transaction | null;
  defaultType?: DialogType;
  defaultAccountId?: string;
  defaultTransferAccountId?: string;
  defaultAmount?: number;
  defaultDescription?: string;
  defaultFinancingMonths?: number;
}) {
  const { state, addTransaction, updateTransaction, deleteTransaction } = useStore();
  const { notify } = useToast();

  const [type, setType] = useState<DialogType>(defaultType);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(toISO(new Date()));
  const [accountId, setAccountId] = useState(state.accounts[0]?.id ?? '');
  const [categoryId, setCategoryId] = useState('');
  const [transferAccountId, setTransferAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [excluded, setExcluded] = useState(false);
  const [financingMonths, setFinancingMonths] = useState(0);
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splits, setSplits] = useState<DraftSplit[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [error, setError] = useState('');

  const account = state.accounts.find((entry) => entry.id === accountId);
  const isCard = account?.type === 'credit_card';
  const showFinancing = isCard && type === 'expense';
  const numericAmount = Number(amount.replace(',', '.')) || 0;

  useEffect(() => {
    if (!open) return;
    if (transaction) {
      setType(transaction.type as DialogType);
      setAmount(String(transaction.amount));
      setDescription(transaction.description);
      setMerchant(transaction.merchant);
      setDate(transaction.date);
      setAccountId(transaction.accountId);
      setCategoryId(transaction.categoryId ?? '');
      setTransferAccountId(transaction.transferAccountId ?? '');
      setNotes(transaction.notes ?? '');
      setExcluded(transaction.excluded);
      setFinancingMonths(transaction.financing?.months ?? 0);
      const existingSplits = transaction.splits ?? [];
      setSplitEnabled(existingSplits.length > 0);
      setSplits(
        existingSplits.map((s) => ({
          id: s.id,
          categoryId: s.categoryId ?? '',
          amount: String(s.amount),
        })),
      );
      setTags(transaction.tags ?? []);
      setTagInput('');
      setShowSuggestions(false);
    } else {
      const initialAccountId = defaultAccountId || state.accounts[0]?.id || '';
      setType(defaultType);
      setAmount(defaultAmount && defaultAmount > 0 ? String(Math.round(defaultAmount * 100) / 100) : '');
      setDescription(defaultDescription ?? '');
      setMerchant(defaultDescription ?? '');
      setDate(toISO(new Date()));
      setAccountId(initialAccountId);
      setCategoryId('');
      setTransferAccountId(
        defaultTransferAccountId ||
          state.accounts.find((entry) => entry.id !== initialAccountId)?.id ||
          '',
      );
      setNotes('');
      setExcluded(false);
      setFinancingMonths(defaultFinancingMonths);
      setSplitEnabled(false);
      setSplits([]);
      setTags([]);
      setTagInput('');
      setShowSuggestions(false);
    }
    setError('');
  }, [
    open,
    transaction,
    defaultType,
    defaultAccountId,
    defaultTransferAccountId,
    defaultAmount,
    defaultDescription,
    defaultFinancingMonths,
    state.accounts,
  ]);

  const categories = useMemo(
    () =>
      state.categories.filter((category) =>
        type === 'income' ? category.kind === 'income' : category.kind === 'expense',
      ),
    [state.categories, type],
  );

  // Índice de sugerencias aprendidas del historial para autocompletar
  const suggestions = useMemo(() => {
    if (transaction || type === 'transfer') return [];
    const q = description.trim().toLowerCase();
    if (q.length < 2) return [];
    const seen = new Set<string>();
    const out: Array<{ description: string; merchant: string; categoryId: string | null; accountId: string }> = [];
    for (const tx of state.transactions) {
      if (tx.type !== type) continue;
      const key = `${tx.description.toLowerCase()}|${tx.merchant.toLowerCase()}`;
      if (seen.has(key)) continue;
      if (
        tx.description.toLowerCase().includes(q) ||
        tx.merchant.toLowerCase().includes(q)
      ) {
        seen.add(key);
        out.push({
          description: tx.description,
          merchant: tx.merchant,
          categoryId: tx.categoryId,
          accountId: tx.accountId,
        });
        if (out.length >= 5) break;
      }
    }
    return out;
  }, [state.transactions, description, transaction, type]);

  const existingTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of state.transactions) {
      for (const t of tx.tags ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag)
      .filter((t) => !tags.includes(t))
      .slice(0, 8);
  }, [state.transactions, tags]);

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#+/, '').toLowerCase();
    if (!clean) return;
    if (!tags.includes(clean)) setTags((prev) => [...prev, clean]);
    setTagInput('');
  };

  const splitSum = useMemo(
    () =>
      splits.reduce(
        (acc, s) => acc + (Number(s.amount.replace(',', '.')) || 0),
        0,
      ),
    [splits],
  );

  const toggleSplit = (checked: boolean) => {
    setSplitEnabled(checked);
    if (checked && splits.length === 0) {
      const half = numericAmount > 0 ? Math.round((numericAmount / 2) * 100) / 100 : 0;
      const rest = numericAmount > 0 ? Math.round((numericAmount - half) * 100) / 100 : 0;
      setSplits([
        { id: uid('sp'), categoryId: categoryId || '', amount: half ? String(half) : '' },
        { id: uid('sp'), categoryId: '', amount: rest ? String(rest) : '' },
      ]);
    }
  };

  const submit = () => {
    const numeric = Number(amount.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Introduce un importe mayor que cero.');
      return;
    }
    if (!description.trim()) {
      setError('Pon una descripción para reconocer el movimiento.');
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

    let resolvedSplits: TransactionSplit[] | undefined;
    if (type !== 'transfer' && splitEnabled) {
      resolvedSplits = splits
        .map((s) => ({
          id: s.id,
          categoryId: s.categoryId || null,
          amount: Math.round((Number(s.amount.replace(',', '.')) || 0) * 100) / 100,
        }))
        .filter((s) => s.amount > 0);
      if (resolvedSplits.length < 2) {
        setError('Si divides el movimiento, indica al menos 2 partes con importe mayor que cero.');
        return;
      }
      const total = resolvedSplits.reduce((acc, s) => acc + s.amount, 0);
      if (Math.abs(total - numeric) > 0.02) {
        setError('La suma de las partes divididas debe coincidir con el importe total.');
        return;
      }
    }

    const pendingTag = tagInput.trim().replace(/^#+/, '').toLowerCase();
    const finalTags = pendingTag && !tags.includes(pendingTag) ? [...tags, pendingTag] : tags;

    const payload = {
      accountId,
      date,
      description: description.trim(),
      merchant: merchant.trim() || description.trim(),
      amount: numeric,
      type,
      categoryId:
        type === 'transfer'
          ? null
          : resolvedSplits
            ? resolvedSplits[0].categoryId
            : categoryId || null,
      splits: resolvedSplits,
      tags: finalTags.length > 0 ? finalTags : undefined,
      notes: notes.trim() || undefined,
      excluded,
      transferAccountId: type === 'transfer' ? transferAccountId : undefined,
      financing:
        showFinancing && financingMonths > 1
          ? { ...(transaction?.financing ?? {}), months: financingMonths }
          : null,
    };

    if (transaction) {
      updateTransaction(transaction.id, payload);
      notify('Movimiento actualizado');
    } else {
      addTransaction(payload);
      notify('Movimiento añadido');
    }
    onClose();
  };

  const remove = () => {
    if (!transaction) return;
    deleteTransaction(transaction.id);
    notify('Movimiento eliminado', 'info');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={transaction ? 'Editar movimiento' : 'Nuevo movimiento'}
      description="Se guarda en tu navegador. Nada sale de aquí."
      size="md"
      footer={
        <>
          {transaction ? (
            <Button variant="ghost" size="sm" onClick={remove} className="mr-auto text-negative hover:bg-negative-soft hover:text-negative">
              Eliminar
            </Button>
          ) : null}
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="md" onClick={submit}>
            {transaction ? 'Guardar cambios' : 'Añadir movimiento'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5">
          {(
            [
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
              { value: 'transfer', label: 'Transferencia' },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setType(option.value);
                setCategoryId('');
              }}
              className={cn(
                'flex-1 rounded-[7px] px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                type === option.value
                  ? 'bg-surface text-fg shadow-sm ring-1 ring-line'
                  : 'text-fg-subtle hover:text-fg',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-line bg-surface-2 px-4 py-3">
          <label className="text-[11px] font-medium tracking-[0.03em] text-fg-subtle uppercase">
            Importe
          </label>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-medium text-fg-subtle">{symbolFor(state.settings.currency)}</span>
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="0,00"
              className="w-full bg-transparent text-[26px] font-semibold tracking-[-0.02em] text-fg tabular outline-none placeholder:text-fg-subtle/50"
              autoFocus
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Descripción" htmlFor="tx-description" className="relative sm:col-span-2">
            <Input
              id="tx-description"
              value={description}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => window.setTimeout(() => setShowSuggestions(false), 150)}
              onChange={(event) => {
                setDescription(event.target.value);
                setShowSuggestions(true);
              }}
              placeholder="Compra en el supermercado"
              autoComplete="off"
            />
            {showSuggestions && suggestions.length > 0 ? (
              <div className="absolute top-full right-0 left-0 z-20 mt-1 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
                {suggestions.map((sug) => {
                  const sugCat = sug.categoryId
                    ? state.categories.find((c) => c.id === sug.categoryId)
                    : null;
                  return (
                    <button
                      key={`${sug.description}-${sug.merchant}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setDescription(sug.description);
                        setMerchant(sug.merchant);
                        if (sug.categoryId) setCategoryId(sug.categoryId);
                        if (!defaultAccountId && sug.accountId) setAccountId(sug.accountId);
                        setShowSuggestions(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] transition-colors hover:bg-surface-hover"
                    >
                      <span className="min-w-0 truncate font-medium text-fg">
                        {sug.description}
                        {sug.merchant !== sug.description ? (
                          <span className="ml-1.5 font-normal text-fg-subtle">· {sug.merchant}</span>
                        ) : null}
                      </span>
                      {sugCat ? (
                        <span className="shrink-0 text-[11px] text-fg-subtle">{sugCat.name}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </Field>
          <Field label="Comercio" htmlFor="tx-merchant">
            <Input
              id="tx-merchant"
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
              placeholder="Mercadona"
            />
          </Field>
          <Field label="Fecha" htmlFor="tx-date">
            <Input
              id="tx-date"
              type="date"
              lang="es-ES"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <Field label={type === 'transfer' ? 'Desde' : 'Cuenta'} htmlFor="tx-account">
            <Select
              id="tx-account"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {state.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          {type === 'transfer' ? (
            <Field label="Hacia" htmlFor="tx-target">
              <Select
                id="tx-target"
                value={transferAccountId}
                onChange={(event) => setTransferAccountId(event.target.value)}
              >
                {state.accounts
                  .filter((account) => account.id !== accountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : (
            <Field label="Categoría" htmlFor="tx-category">
              <Select
                id="tx-category"
                value={categoryId}
                disabled={splitEnabled}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">{splitEnabled ? 'Dividido entre categorías' : 'Sin categoría'}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {type !== 'transfer' ? (
            <div className="space-y-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 sm:col-span-2">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[12px] font-medium text-fg">
                  <input
                    type="checkbox"
                    checked={splitEnabled}
                    onChange={(e) => toggleSplit(e.target.checked)}
                    className="size-3.5 cursor-pointer accent-[var(--accent)]"
                  />
                  Dividir entre varias categorías
                </span>
                {splitEnabled && numericAmount > 0 ? (
                  <span
                    className={cn(
                      'text-[11px] font-medium tabular',
                      Math.abs(splitSum - numericAmount) <= 0.02 ? 'text-positive' : 'text-warning',
                    )}
                  >
                    <Money value={splitSum} decimals /> / <Money value={numericAmount} decimals />
                  </span>
                ) : null}
              </label>

              {splitEnabled ? (
                <div className="space-y-2 pt-1">
                  {splits.map((split, idx) => (
                    <div key={split.id} className="flex items-center gap-2">
                      <Select
                        value={split.categoryId}
                        onChange={(e) =>
                          setSplits((prev) =>
                            prev.map((s) =>
                              s.id === split.id ? { ...s, categoryId: e.target.value } : s,
                            ),
                          )
                        }
                        className="h-8.5 flex-1 text-[12.5px]"
                      >
                        <option value="">Sin categoría</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        value={split.amount}
                        onChange={(e) =>
                          setSplits((prev) =>
                            prev.map((s) =>
                              s.id === split.id ? { ...s, amount: e.target.value } : s,
                            ),
                          )
                        }
                        inputMode="decimal"
                        placeholder="0,00"
                        className="h-8.5 w-28 text-right text-[12.5px]"
                      />
                      {splits.length > 2 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setSplits((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-negative-soft hover:text-negative"
                          aria-label="Quitar parte"
                        >
                          <Icon name="X" className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const remaining = Math.max(0, Math.round((numericAmount - splitSum) * 100) / 100);
                      setSplits((prev) => [
                        ...prev,
                        { id: uid('sp'), categoryId: '', amount: remaining > 0 ? String(remaining) : '' },
                      ]);
                    }}
                  >
                    <Icon name="Plus" className="size-3.5" />
                    Añadir parte
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-2 sm:col-span-2">
            <Field label="Etiquetas" htmlFor="tx-tag-input" hint="Pulsa Enter o coma para añadir">
              <div className="flex gap-2">
                <Input
                  id="tx-tag-input"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTag(tagInput);
                    }
                  }}
                  placeholder="viaje-japon, reembolsable…"
                />
                {tagInput.trim() ? (
                  <Button type="button" variant="secondary" size="md" onClick={() => addTag(tagInput)}>
                    Añadir
                  </Button>
                ) : null}
              </div>
            </Field>
            {tags.length > 0 || existingTags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/20"
                  >
                    #{tag}
                    <Icon name="X" className="size-2.5" />
                  </button>
                ))}
                {existingTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => addTag(tag)}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-fg-subtle hover:border-line-strong hover:text-fg"
                  >
                    +#{tag}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <Field label="Notas" htmlFor="tx-notes" className="sm:col-span-2" hint="Opcional">
            <Textarea
              id="tx-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Cualquier detalle que quieras recordar"
            />
          </Field>
        </div>

        {showFinancing ? (
          <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={financingMonths > 1}
                onChange={(event) => setFinancingMonths(event.target.checked ? 12 : 0)}
                className="mt-0.5 size-3.5 cursor-pointer accent-[var(--accent)]"
              />
              <span>
                <span className="block text-[12.5px] font-medium text-fg">
                  A meses sin intereses
                </span>
                <span className="block text-[11px] leading-snug text-fg-subtle">
                  La deuda completa se registra ahora; cada estado de cuenta cobra una cuota.
                </span>
              </span>
            </label>

            {financingMonths > 1 ? (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] text-fg-muted">Plazo</span>
                  <div className="flex flex-wrap gap-1">
                    {FINANCING_OPTIONS.map((months) => (
                      <button
                        key={months}
                        type="button"
                        onClick={() => setFinancingMonths(months)}
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                          financingMonths === months
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface text-fg-subtle hover:text-fg',
                        )}
                      >
                        {months}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface px-2.5 py-1.5">
                  <p className="text-[12px] font-medium text-fg tabular">
                    {financingMonths} cuotas de{' '}
                    <Money value={numericAmount / financingMonths} decimals />
                    <span className="font-normal text-fg-subtle"> al mes</span>
                  </p>
                  {account ? (
                    <p className="text-[10.5px] text-fg-subtle">
                      Primera cuota en el corte del{' '}
                      {formatDate(periodForDate(account.cycle ?? DEFAULT_CYCLE, date).cutoff, 'medium')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12.5px] text-negative">
            {error}
          </p>
        ) : null}

        <label className="flex items-start gap-2.5 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
          <input
            type="checkbox"
            checked={excluded}
            onChange={(event) => setExcluded(event.target.checked)}
            className="mt-0.5 size-3.5 cursor-pointer accent-[var(--accent)]"
          />
          <span>
            <span className="block text-[12.5px] font-medium text-fg">Excluir de estadísticas</span>
            <span className="block text-[11px] leading-snug text-fg-subtle">
              Afecta al saldo de la cuenta pero no cuenta como ingreso ni gasto. Útil para
              traspasos y movimientos de mercado.
            </span>
          </span>
        </label>
      </div>
    </Modal>
  );
}
