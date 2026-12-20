import { useMemo, useState } from 'react';
import { useStore } from '@/lib/store';
import type { Account, AccountType, InterestBasis, InterestFrequency } from '@/lib/types';
import { accountTypeMeta, ACCOUNT_TYPE_OPTIONS, CATEGORY_COLORS } from '@/lib/accountMeta';
import { assetsAndDebts, currentBalances, netWorthSeries } from '@/lib/analytics';
import {
  INTEREST_FREQUENCY_OPTIONS,
  effectiveAnnualRate,
  estimateInterest,
  frequencyLabel,
  interestTotalFor,
  nextPostingDate,
} from '@/lib/interest';
import { formatDate, formatPercent, toISO } from '@/lib/format';
import { DEFAULT_CYCLE, cardSummary } from '@/lib/statement';
import { CardPeriodsDialog } from '@/components/accounts/CardPeriodsDialog';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState, SectionTitle } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money, useMoney } from '@/components/ui/Money';
import { Badge, Progress } from '@/components/ui/Primitives';
import { Sparkline } from '@/components/charts/Charts';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type FormState = {
  name: string;
  institution: string;
  type: AccountType;
  currency: string;
  balance: string;
  creditLimit: string;
  color: string;
  hiddenOnDashboard: boolean;
  archived: boolean;
  interestEnabled: boolean;
  interestRate: string;
  interestBasis: InterestBasis;
  interestFrequency: InterestFrequency;
  interestStartDate: string;
  cutoffDay: string;
  dueDay: string;
  cardAnnualRate: string;
  cardMinPaymentPct: string;
};

const emptyForm = (currency: string): FormState => ({
  name: '',
  institution: '',
  type: 'checking',
  currency,
  balance: '',
  creditLimit: '',
  color: CATEGORY_COLORS[3],
  hiddenOnDashboard: false,
  archived: false,
  interestEnabled: false,
  interestRate: '3',
  interestBasis: 'nominal',
  interestFrequency: 'daily',
  interestStartDate: toISO(new Date()),
  cutoffDay: String(DEFAULT_CYCLE.cutoffDay),
  dueDay: String(DEFAULT_CYCLE.dueDay),
  cardAnnualRate: '',
  cardMinPaymentPct: '',
});

export function AccountsPage() {
  const { state, balances, netWorth, addAccount, updateAccount, deleteAccount } = useStore();
  const { notify } = useToast();
  const points = useMemo(() => netWorthSeries(state), [state]);
  const { assets, debts } = useMemo(() => assetsAndDebts(state), [state]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm(state.settings.currency));
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState<Account | null>(null);
  const [periodsAccount, setPeriodsAccount] = useState<Account | null>(null);
  const [payingCard, setPayingCard] = useState<{ account: Account; amount: number } | null>(null);

  const defaultSourceId = useMemo(() => {
    const preferred = state.accounts.find(
      (entry) =>
        !entry.archived &&
        entry.id !== payingCard?.account.id &&
        (entry.type === 'checking' || entry.type === 'savings' || entry.type === 'cash'),
    );
    return preferred?.id ?? state.accounts.find((entry) => entry.id !== payingCard?.account.id)?.id;
  }, [state.accounts, payingCard?.account.id]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm(state.settings.currency));
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (account: Account) => {
    setEditing(account);
    setForm({
      name: account.name,
      institution: account.institution,
      type: account.type,
      currency: account.currency,
      balance: String(Math.round((balances[account.id] ?? 0) * 100) / 100),
      creditLimit: account.creditLimit ? String(account.creditLimit) : '',
      color: account.color,
      hiddenOnDashboard: account.hiddenOnDashboard,
      archived: account.archived,
      interestEnabled: !!account.interest?.enabled,
      interestRate: String(account.interest?.annualRate ?? 3),
      interestBasis: account.interest?.basis ?? 'nominal',
      interestFrequency: account.interest?.frequency ?? 'daily',
      interestStartDate: account.interest?.startDate ?? toISO(new Date()),
      cutoffDay: String(account.cycle?.cutoffDay ?? DEFAULT_CYCLE.cutoffDay),
      dueDay: String(account.cycle?.dueDay ?? DEFAULT_CYCLE.dueDay),
      cardAnnualRate: account.cardTerms?.annualRate ? String(account.cardTerms.annualRate) : '',
      cardMinPaymentPct: account.cardTerms?.minPaymentPct ? String(account.cardTerms.minPaymentPct) : '',
    });
    setError('');
    setDialogOpen(true);
  };

  /**
   * El saldo mostrado incluye los intereses devengados, así que al fijar un
   * saldo hay que despejar el saldo inicial por aproximaciones sucesivas.
   */
  const solveInitialBalance = (target: number, draft: Account) => {
    let initial = draft.initialBalance;
    for (let pass = 0; pass < 5; pass += 1) {
      const exists = state.accounts.some((account) => account.id === draft.id);
      const accounts = exists
        ? state.accounts.map((account) =>
            account.id === draft.id ? { ...draft, initialBalance: initial } : account,
          )
        : [...state.accounts, { ...draft, initialBalance: initial }];
      const balance = currentBalances({ ...state, accounts })[draft.id] ?? 0;
      const diff = target - balance;
      if (Math.abs(diff) < 0.005) break;
      initial += diff;
    }
    return Math.round(initial * 100) / 100;
  };

  const submit = () => {
    if (!form.name.trim()) {
      setError('Ponle un nombre a la cuenta.');
      return;
    }
    const desired = Number(form.balance.replace(',', '.')) || 0;
    const limit = Number(form.creditLimit.replace(',', '.')) || undefined;

    const wantsInterest = form.type === 'savings' && form.interestEnabled;
    const rate = Number(form.interestRate.replace(',', '.'));
    if (wantsInterest && (!Number.isFinite(rate) || rate <= 0 || rate > 100)) {
      setError('El interés anual debe estar entre 0 y 100 %.');
      return;
    }
    if (wantsInterest && !form.interestStartDate) {
      setError('Indica desde cuándo devenga el interés.');
      return;
    }

    const interest = wantsInterest
      ? {
          enabled: true,
          annualRate: Math.round(rate * 1000) / 1000,
          basis: form.interestBasis,
          frequency: form.interestFrequency,
          startDate: form.interestStartDate,
        }
      : null;

    const isCard = form.type === 'credit_card';
    const cutoffDay = Math.round(Number(form.cutoffDay));
    const dueDay = Math.round(Number(form.dueDay));
    if (isCard && (!(cutoffDay >= 1 && cutoffDay <= 31) || !(dueDay >= 1 && dueDay <= 31))) {
      setError('Los días de corte y vencimiento deben estar entre 1 y 31.');
      return;
    }
    const cycle = isCard ? { cutoffDay, dueDay } : null;
    const cardRate = Number(form.cardAnnualRate.replace(',', '.'));
    const cardMinPct = Number(form.cardMinPaymentPct.replace(',', '.'));
    const cardTerms =
      isCard && ((Number.isFinite(cardRate) && cardRate > 0) || (Number.isFinite(cardMinPct) && cardMinPct > 0))
        ? {
            annualRate: Number.isFinite(cardRate) && cardRate > 0 ? cardRate : undefined,
            minPaymentPct: Number.isFinite(cardMinPct) && cardMinPct > 0 ? cardMinPct : undefined,
          }
        : null;

    if (editing) {
      const current = balances[editing.id] ?? 0;
      const draft: Account = {
        ...editing,
        initialBalance: editing.initialBalance + (desired - current),
        interest,
        cycle,
      };
      updateAccount(editing.id, {
        name: form.name.trim(),
        institution: form.institution.trim(),
        type: form.type,
        currency: form.currency,
        color: form.color,
        creditLimit: isCard ? limit : undefined,
        hiddenOnDashboard: form.hiddenOnDashboard,
        archived: form.archived,
        interest,
        cycle,
        cardTerms,
        initialBalance: solveInitialBalance(desired, draft),
      });
      notify('Cuenta actualizada');
    } else {
      const draft: Account = {
        id: 'acc_draft',
        name: form.name.trim(),
        institution: form.institution.trim() || 'Sin banco',
        type: form.type,
        currency: form.currency,
        color: form.color,
        initialBalance: desired,
        creditLimit: isCard ? limit : undefined,
        hiddenOnDashboard: form.hiddenOnDashboard,
        archived: form.archived,
        createdAt: new Date().toISOString(),
        interest,
        cycle,
        cardTerms,
      };
      addAccount({
        name: draft.name,
        institution: draft.institution,
        type: draft.type,
        currency: draft.currency,
        color: draft.color,
        creditLimit: draft.creditLimit,
        hiddenOnDashboard: draft.hiddenOnDashboard,
        archived: draft.archived,
        interest: draft.interest,
        cycle: draft.cycle,
        cardTerms: draft.cardTerms,
        initialBalance: solveInitialBalance(desired, draft),
      });
      notify('Cuenta creada');
    }
    setDialogOpen(false);
  };

  const sorted = useMemo(() => {
    const order: AccountType[] = [
      'checking',
      'savings',
      'cash',
      'investment',
      'property',
      'credit_card',
      'loan',
    ];
    return [...state.accounts].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  }, [state.accounts]);

  const active = sorted.filter((account) => !account.archived);
  const archived = sorted.filter((account) => account.archived);
  const assetAccounts = active.filter((account) => (balances[account.id] ?? 0) >= 0);
  const debtAccounts = active.filter((account) => (balances[account.id] ?? 0) < 0);

  const accountSeries = (account: Account) => {
    const values = points
      .map((point) => point.byAccount[account.id])
      .filter((value): value is number => value !== undefined);
    return values.slice(-60);
  };

  const deltaFor = (account: Account) => {
    const values = accountSeries(account);
    if (values.length < 2) return 0;
    return Math.round((values[values.length - 1] - values[0]) * 100) / 100;
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Patrimonio"
        title="Cuentas"
        description="Todo tu dinero en un sitio: corrientes, ahorro, tarjetas, inversión y deudas."
        actions={
          <Button variant="primary" size="md" onClick={openNew}>
            <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
            Nueva cuenta
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Patrimonio neto', value: netWorth, tone: 'text-fg', icon: 'Scale' },
          { label: 'Activos', value: assets, tone: 'text-positive', icon: 'TrendingUp' },
          { label: 'Deudas', value: debts, tone: 'text-negative', icon: 'TrendingDown' },
        ].map((tile) => (
          <div key={tile.label} className="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-medium tracking-[0.05em] text-fg-subtle uppercase">
                {tile.label}
              </p>
              <Icon name={tile.icon} className="size-3.5 text-fg-subtle" />
            </div>
            <p className={cn('mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.025em] tabular', tile.tone)}>
              <Money value={tile.value} />
            </p>
          </div>
        ))}
      </div>

      {state.accounts.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="Wallet" className="size-5" />}
            title="Sin cuentas todavía"
            description="Empieza añadiendo tu cuenta corriente. Después podrás registrar movimientos sobre ella."
            action={
              <Button variant="primary" size="sm" onClick={openNew}>
                Añadir cuenta
              </Button>
            }
          />
        </Panel>
      ) : null}

      {assetAccounts.length > 0 ? (
        <section>
          <SectionTitle>Activos · {assetAccounts.length}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {assetAccounts.map((account) => (
              <AccountTile
                key={account.id}
                account={account}
                balance={balances[account.id] ?? 0}
                series={accountSeries(account)}
                delta={deltaFor(account)}
                onEdit={() => openEdit(account)}
                onDelete={() => setConfirming(account)}
                onPeriods={() => setPeriodsAccount(account)}
                onPay={(amount) => setPayingCard({ account, amount })}
              />
            ))}
          </div>
        </section>
      ) : null}

      {debtAccounts.length > 0 ? (
        <section>
          <SectionTitle>Deudas · {debtAccounts.length}</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {debtAccounts.map((account) => (
              <AccountTile
                key={account.id}
                account={account}
                balance={balances[account.id] ?? 0}
                series={accountSeries(account)}
                delta={deltaFor(account)}
                onEdit={() => openEdit(account)}
                onDelete={() => setConfirming(account)}
                onPeriods={() => setPeriodsAccount(account)}
                onPay={(amount) => setPayingCard({ account, amount })}
              />
            ))}
          </div>
        </section>
      ) : null}

      {archived.length > 0 ? (
        <section>
          <SectionTitle>Archivadas · {archived.length}</SectionTitle>
          <Panel className="divide-y divide-line/60">
            {archived.map((account) => (
              <div key={account.id} className="flex items-center gap-3 px-4 py-2.5">
                <Icon name={accountTypeMeta[account.type].icon} className="size-4 text-fg-subtle" />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-muted">{account.name}</span>
                <span className="text-[12px] text-fg-subtle tabular">
                  <Money value={balances[account.id] ?? 0} />
                </span>
                <Button variant="ghost" size="sm" onClick={() => openEdit(account)}>
                  Restaurar
                </Button>
              </div>
            ))}
          </Panel>
        </section>
      ) : null}

      <Modal
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Editar cuenta' : 'Nueva cuenta'}
        description="El saldo actual se ajusta automáticamente con los movimientos."
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={submit}>
              {editing ? 'Guardar cambios' : 'Crear cuenta'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre" htmlFor="account-name">
              <Input
                id="account-name"
                value={form.name}
                onChange={(event) => set('name', event.target.value)}
                placeholder="Cuenta corriente"
              />
            </Field>
            <Field label="Banco o entidad" htmlFor="account-institution">
              <Input
                id="account-institution"
                value={form.institution}
                onChange={(event) => set('institution', event.target.value)}
                placeholder="BBVA"
              />
            </Field>
            <Field label="Tipo" htmlFor="account-type">
              <Select
                id="account-type"
                value={form.type}
                onChange={(event) => set('type', event.target.value as AccountType)}
              >
                {ACCOUNT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Saldo actual"
              htmlFor="account-balance"
              hint={form.type === 'credit_card' || form.type === 'loan' ? 'Usa un número negativo para la deuda.' : undefined}
            >
              <Input
                id="account-balance"
                value={form.balance}
                onChange={(event) => set('balance', event.target.value)}
                inputMode="decimal"
                placeholder="0,00"
              />
            </Field>
            {form.type === 'credit_card' ? (
              <>
                <Field label="Límite de crédito" htmlFor="account-limit">
                  <Input
                    id="account-limit"
                    value={form.creditLimit}
                    onChange={(event) => set('creditLimit', event.target.value)}
                    inputMode="decimal"
                    placeholder="3000"
                  />
                </Field>
                <Field label="Día de corte" htmlFor="account-cutoff" hint="Cierra el periodo.">
                  <Input
                    id="account-cutoff"
                    value={form.cutoffDay}
                    onChange={(event) => set('cutoffDay', event.target.value)}
                    inputMode="numeric"
                    placeholder="20"
                  />
                </Field>
                <Field label="Día de vencimiento" htmlFor="account-due" hint="Fecha límite de pago.">
                  <Input
                    id="account-due"
                    value={form.dueDay}
                    onChange={(event) => set('dueDay', event.target.value)}
                    inputMode="numeric"
                    placeholder="10"
                  />
                </Field>
                <Field label="Tasa anual (%)" htmlFor="account-card-rate" hint="Opcional · para simular intereses.">
                  <Input
                    id="account-card-rate"
                    value={form.cardAnnualRate}
                    onChange={(event) => set('cardAnnualRate', event.target.value)}
                    inputMode="decimal"
                    placeholder="36"
                  />
                </Field>
                <Field label="Pago mínimo (%)" htmlFor="account-card-min" hint="Opcional · ej. 5 %.">
                  <Input
                    id="account-card-min"
                    value={form.cardMinPaymentPct}
                    onChange={(event) => set('cardMinPaymentPct', event.target.value)}
                    inputMode="decimal"
                    placeholder="5"
                  />
                </Field>
              </>
            ) : null}
            <Field label="Color" htmlFor="account-color" className="sm:col-span-2">
              <div className="flex max-w-[240px] flex-wrap gap-1.5 pt-1">
                {CATEGORY_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => set('color', color)}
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
          </div>

          {form.type === 'savings' ? (
            <InterestSection
              form={form}
              set={set}
              balance={Number(form.balance.replace(',', '.')) || 0}
            />
          ) : null}

          <div className="divide-y divide-line rounded-lg border border-line px-3">
            <Toggle
              checked={form.hiddenOnDashboard}
              onChange={(next) => set('hiddenOnDashboard', next)}
              label="Ocultar del resumen"
              description="Sigue contando para el patrimonio, pero no aparece en las tarjetas del inicio."
            />
            <Toggle
              checked={form.archived}
              onChange={(next) => set('archived', next)}
              label="Archivar cuenta"
              description="Se conserva el historial pero deja de sumar en el patrimonio."
            />
          </div>
          {error ? (
            <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12.5px] text-negative">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title="Eliminar cuenta"        description="Esta acción no se puede deshacer."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setConfirming(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              size="md"
              onClick={() => {
                if (!confirming) return;
                deleteAccount(confirming.id);
                notify('Cuenta y movimientos eliminados', 'info');
                setConfirming(null);
              }}
            >
              Eliminar todo
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Vas a eliminar <strong className="text-fg">{confirming?.name}</strong> y todos sus movimientos
          asociados. Si solo quieres dejar de verla, archívala en lugar de borrarla.
        </p>
      </Modal>

      <CardPeriodsDialog
        account={periodsAccount}
        open={!!periodsAccount}
        onClose={() => setPeriodsAccount(null)}
      />

      <TransactionDialog
        open={!!payingCard}
        onClose={() => setPayingCard(null)}
        defaultType="transfer"
        defaultAccountId={defaultSourceId}
        defaultTransferAccountId={payingCard?.account.id}
        defaultAmount={payingCard?.amount}
        defaultDescription={payingCard ? `Pago tarjeta ${payingCard.account.name}` : undefined}
      />
    </div>
  );
}

function AccountTile({
  account,
  balance,
  series,
  delta,
  onEdit,
  onDelete,
  onPeriods,
  onPay,
}: {
  account: Account;
  balance: number;
  series: number[];
  delta: number;
  onEdit: () => void;
  onDelete: () => void;
  onPeriods: () => void;
  onPay: (amount: number) => void;
}) {
  const meta = accountTypeMeta[account.type];
  const { state } = useStore();
  const interestTotal = account.interest?.enabled ? interestTotalFor(state, account.id) : 0;
  const card = account.cycle && account.type === 'credit_card' ? cardSummary(state, account) : null;
  const usage =
    account.type === 'credit_card' && account.creditLimit
      ? Math.min(100, (Math.abs(Math.min(0, balance)) / account.creditLimit) * 100)
      : null;

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-line-strong">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-70"
        style={{ background: `linear-gradient(90deg, transparent, ${account.color}, transparent)` }}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border"
            style={{ backgroundColor: `${account.color}16`, borderColor: `${account.color}2e`, color: account.color }}
          >
            <Icon name={meta.icon} className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">{account.name}</p>
            <p className="flex items-center gap-1 truncate text-[11px] text-fg-subtle">
              {account.institution}
              <span className="text-fg-subtle/60">·</span>
              {meta.label}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={onEdit}
            className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
            aria-label={`Editar ${account.name}`}
          >
            <Icon name="Pencil" className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-negative-soft hover:text-negative"
            aria-label={`Eliminar ${account.name}`}
          >
            <Icon name="Trash2" className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-[20px] leading-none font-semibold tracking-[-0.025em] text-fg tabular">
            <Money value={balance} decimals={Math.abs(balance) < 1000} />
          </p>
          <p
            className={cn(
              'mt-1 flex items-center gap-1 text-[11px] font-medium tabular',
              Math.abs(delta) < 0.5
                ? 'text-fg-subtle'
                : delta > 0
                  ? 'text-positive'
                  : 'text-negative',
            )}
          >
            {Math.abs(delta) >= 0.5 ? (
              <>
                <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  {delta > 0 ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
                </svg>
                <Money value={Math.abs(delta)} compact />
                <span className="font-normal text-fg-subtle">60 días</span>
              </>
            ) : (
              <span className="font-normal">Sin cambios en 60 días</span>
            )}
          </p>
        </div>
        <div className="w-24 shrink-0">
          <Sparkline values={series} color={account.color} height={28} />
        </div>
      </div>

      {card ? (
        <div
          className={cn(
            'mt-3 rounded-lg border px-2.5 py-2',
            card.payable > 0
              ? 'border-accent/30 bg-accent-soft/40'
              : 'border-line bg-surface-2/60',
          )}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onPeriods();
            }}
            className="w-full text-left"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10px] font-medium tracking-[0.04em] text-fg-subtle uppercase">
                A pagar
              </span>
              <span className="text-[14px] leading-none font-semibold text-fg tabular">
                <Money value={card.payable} decimals />
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2 text-[10.5px] text-fg-subtle">
              <span>
                {card.dueDate ? `vence ${formatDate(card.dueDate, 'short')}` : 'sin cortes'}
              </span>
              <span className="tabular">
                en curso <Money value={card.inProgress} />
              </span>
            </div>
          </button>
          <div className="mt-1.5 flex items-center gap-2">
            <Progress
              value={usage ?? 0}
              tone={(usage ?? 0) > 70 ? 'negative' : (usage ?? 0) > 40 ? 'warning' : 'positive'}
              height="h-1"
            />
            {card.payable > 0 ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onPay(card.payable);
                }}
                className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
              >
                Pagar
              </button>
            ) : null}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onPeriods();
              }}
              className="shrink-0 text-[10px] font-medium text-accent hover:underline"
            >
              Ver periodos
            </button>
          </div>
        </div>
      ) : usage !== null ? (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[10.5px] text-fg-subtle">
            <span>Crédito usado</span>
            <span className="tabular">{Math.round(usage)}%</span>
          </div>
          <Progress value={usage} tone={usage > 70 ? 'negative' : usage > 40 ? 'warning' : 'positive'} height="h-1" />
        </div>
      ) : null}

      {account.interest?.enabled ? (
        <div className="mt-3 rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-fg-muted">
              <Icon name="Coins" className="size-3 text-positive" />
              {account.interest.annualRate} % {account.interest.basis === 'nominal' ? 'TIN' : 'TAE'} ·{' '}
              {frequencyLabel(account.interest.frequency).toLowerCase()}
            </span>
            <span className="text-[10.5px] text-fg-subtle tabular">
              {formatPercent(effectiveAnnualRate(account.interest), 2)} TAE
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-fg-subtle">
            Intereses generados:{' '}
            <span className="font-medium text-positive tabular">
              +<Money value={interestTotal} />
            </span>
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex items-center gap-1.5">
        {account.hiddenOnDashboard ? <Badge tone="neutral">Oculta en el inicio</Badge> : null}
        {account.archived ? <Badge tone="warning">Archivada</Badge> : null}
        {!account.hiddenOnDashboard && !account.archived ? (
          <span className="text-[10.5px] text-fg-subtle">
            {account.currency} · cuenta activa
          </span>
        ) : null}
      </div>
    </div>
  );
}

function InterestSection({
  form,
  set,
  balance,
}: {
  form: FormState;
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  balance: number;
}) {
  const { format } = useMoney();
  const rule = {
    enabled: true,
    annualRate: Number(form.interestRate.replace(',', '.')) || 0,
    basis: form.interestBasis,
    frequency: form.interestFrequency,
    startDate: form.interestStartDate || toISO(new Date()),
  };
  const estimate = estimateInterest(balance, rule);
  const suffix = {
    daily: 'al día',
    weekly: 'a la semana',
    monthly: 'al mes',
    quarterly: 'al trimestre',
    annual: 'al año',
  }[form.interestFrequency];

  return (
    <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-3">
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={form.interestEnabled}
          onChange={(event) => set('interestEnabled', event.target.checked)}
          className="mt-0.5 size-3.5 cursor-pointer accent-[var(--accent)]"
        />
        <span>
          <span className="block text-[12.5px] font-medium text-fg">Generar intereses</span>
          <span className="block text-[11px] leading-snug text-fg-subtle">
            El saldo sube con los rendimientos según la frecuencia que elijas.
          </span>
        </span>
      </label>

      {form.interestEnabled ? (
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Interés anual" htmlFor="interest-rate">
              <div className="relative">
                <Input
                  id="interest-rate"
                  value={form.interestRate}
                  onChange={(event) => set('interestRate', event.target.value)}
                  inputMode="decimal"
                  placeholder="7"
                  className="pr-7"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-fg-subtle">
                  %
                </span>
              </div>
            </Field>
            <Field label="Tipo" htmlFor="interest-basis">
              <Select
                id="interest-basis"
                value={form.interestBasis}
                onChange={(event) => set('interestBasis', event.target.value as InterestBasis)}
              >
                <option value="nominal">Nominal (TIN)</option>
                <option value="effective">Efectivo (TAE)</option>
              </Select>
            </Field>
            <Field label="Frecuencia de abono" htmlFor="interest-frequency">
              <Select
                id="interest-frequency"
                value={form.interestFrequency}
                onChange={(event) =>
                  set('interestFrequency', event.target.value as InterestFrequency)
                }
              >
                {INTEREST_FREQUENCY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Devenga desde" htmlFor="interest-start">
              <Input
                id="interest-start"
                type="date"
                lang="es-ES"
                max={toISO(new Date())}
                value={form.interestStartDate}
                onChange={(event) => set('interestStartDate', event.target.value)}
              />
            </Field>
          </div>

          <div className="rounded-lg border border-line bg-surface px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[10.5px] tracking-[0.03em] text-fg-subtle uppercase">
                Rendimiento estimado
              </span>
              <span className="text-[10.5px] text-fg-subtle tabular">
                {formatPercent(estimate.effectiveAnnual, 2)} TAE
              </span>
            </div>
            <p className="mt-0.5 text-[13px] font-medium text-fg tabular">
              {format(estimate.perDay, { decimals: true })} al día
              {form.interestFrequency !== 'daily' ? (
                <span className="font-normal text-fg-muted">
                  {' · '}
                  {format(estimate.perPeriod, { decimals: estimate.perPeriod < 100 })} {suffix}
                </span>
              ) : null}
            </p>
            <p className="text-[10.5px] text-fg-subtle">
              Próximo abono: {formatDate(nextPostingDate(rule, toISO(new Date())), 'medium')}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
