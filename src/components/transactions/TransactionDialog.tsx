import { useEffect, useMemo, useState } from 'react';
import type { Transaction } from '@/lib/types';
import { useStore } from '@/lib/store';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { Money } from '@/components/ui/Money';
import { toISO, formatDate, symbolFor } from '@/lib/format';
import { DEFAULT_CYCLE, FINANCING_OPTIONS, periodForDate } from '@/lib/statement';
import { cn } from '@/lib/utils';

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

    const payload = {
      accountId,
      date,
      description: description.trim(),
      merchant: merchant.trim() || description.trim(),
      amount: numeric,
      type,
      categoryId: type === 'transfer' ? null : categoryId || null,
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
          <Field label="Descripción" htmlFor="tx-description" className="sm:col-span-2">
            <Input
              id="tx-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Compra en el supermercado"
            />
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
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Sin categoría</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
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
