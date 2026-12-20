import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore, useLookups } from '@/lib/store';
import type { Account, Transaction } from '@/lib/types';
import {
  buildCardsOverview,
  simulateCardInterest,
  type CardAnalysis,
} from '@/lib/cards';
import { FINANCING_OPTIONS } from '@/lib/statement';
import { formatDate, formatPercent, toISO } from '@/lib/format';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, PanelHeader, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Segmented, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Badge, Progress } from '@/components/ui/Primitives';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type StatementFilter = 'all' | 'open' | 'pending' | 'paid' | 'future';

export function CardsPage() {
  const { state, updateAccount, updateTransaction } = useStore();
  const { categories } = useLookups();
  const { notify } = useToast();
  const navigate = useNavigate();
  const statementsRef = useRef<HTMLDivElement>(null);

  const today = toISO(new Date());
  const overview = useMemo(() => buildCardsOverview(state, today), [state, today]);
  const txMap = useMemo(
    () => new Map(state.transactions.map((tx) => [tx.id, tx])),
    [state.transactions],
  );

  // Estado para visor amplio de estados de cuenta
  const [selectedCardId, setSelectedCardId] = useState('');
  const [statementFilter, setStatementFilter] = useState<StatementFilter>('all');
  const [expandedPeriodId, setExpandedPeriodId] = useState<string | null>(null);

  // Diálogos
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txPreset, setTxPreset] = useState<{
    type?: 'expense' | 'transfer';
    accountId?: string;
    transferAccountId?: string;
    amount?: number;
    description?: string;
  }>({});

  // Modal convertir compra de contado a MSI
  const [deferringTx, setDeferringTx] = useState<Transaction | null>(null);
  const [deferMonths, setDeferMonths] = useState(6);

  // Modal ajustar ciclo / tasa / límite de tarjeta
  const [configuring, setConfiguring] = useState<CardAnalysis | null>(null);

  // Simulador de intereses vs pago total
  const [simCardId, setSimCardId] = useState('');
  const [simPayment, setSimPayment] = useState('');
  const [simRate, setSimRate] = useState('');

  const activeCard = useMemo(
    () =>
      overview.cards.find((c) => c.account.id === selectedCardId) ??
      overview.cards[0] ??
      null,
    [overview.cards, selectedCardId],
  );

  const simCard = useMemo(
    () =>
      overview.cards.find((c) => c.account.id === simCardId) ??
      overview.cards.find((c) => c.payableNow > 0) ??
      overview.cards[0] ??
      null,
    [overview.cards, simCardId],
  );

  useEffect(() => {
    if (!simCard) return;
    const base = simCard.payableNow > 0 ? simCard.payableNow : simCard.totalDebt;
    setSimPayment(base > 0 ? String(simCard.estimatedMinPayment || Math.round(base * 0.25)) : '');
    setSimRate(String(simCard.annualRate));
  }, [simCard?.account.id]);

  // Expandir automáticamente el periodo en curso o el último corte pendiente al cambiar de tarjeta
  useEffect(() => {
    if (!activeCard) {
      setExpandedPeriodId(null);
      return;
    }
    const preferred =
      activeCard.summary.lastClosed && !activeCard.summary.lastClosed.settled
        ? activeCard.summary.lastClosed.period.id
        : activeCard.summary.open?.period.id ??
          activeCard.summary.lastClosed?.period.id ??
          null;
    setExpandedPeriodId(preferred);
  }, [activeCard?.account.id]);

  const paymentSourceId = useMemo(() => {
    const preferred = state.accounts.find(
      (acc) =>
        !acc.archived &&
        (acc.type === 'checking' || acc.type === 'savings' || acc.type === 'cash'),
    );
    return preferred?.id ?? state.accounts[0]?.id;
  }, [state.accounts]);

  const simBaseBalance = simCard
    ? simCard.payableNow > 0
      ? simCard.payableNow
      : simCard.totalDebt
    : 0;

  const simResult = useMemo(() => {
    if (!simCard || simBaseBalance <= 0) return null;
    const pay = Number(simPayment.replace(',', '.')) || 0;
    const rate = Number(simRate.replace(',', '.')) || simCard.annualRate;
    return simulateCardInterest({
      statementBalance: simBaseBalance,
      paymentAmount: pay,
      annualRate: rate,
    });
  }, [simCard, simBaseBalance, simPayment, simRate]);

  const visibleStatements = useMemo(() => {
    if (!activeCard) return [];
    const list = activeCard.summary.statements.slice().reverse();
    return list.filter((st) => {
      if (statementFilter === 'open') return st.status === 'open';
      if (statementFilter === 'pending') return st.status === 'closed' && !st.settled;
      if (statementFilter === 'paid') return st.status === 'closed' && st.settled;
      if (statementFilter === 'future') return st.status === 'future';
      return true;
    });
  }, [activeCard, statementFilter]);

  const openPayCard = (card: CardAnalysis, amount = card.payableNow) => {
    setEditingTx(null);
    setTxPreset({
      type: 'transfer',
      accountId: paymentSourceId,
      transferAccountId: card.account.id,
      amount: amount > 0 ? amount : undefined,
      description: `Pago tarjeta ${card.account.name}`,
    });
    setTxDialogOpen(true);
  };

  const openNewCharge = (card?: CardAnalysis | null) => {
    setEditingTx(null);
    setTxPreset({
      type: 'expense',
      accountId: card?.account.id ?? activeCard?.account.id,
    });
    setTxDialogOpen(true);
  };

  const jumpToStatements = (cardId: string) => {
    setSelectedCardId(cardId);
    statementsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Patrimonio"
        title="Tarjetas de crédito"
        description="Cortes, utilización de línea, estrategia de compra, simulador de intereses y estados de cuenta."
        actions={
          overview.cards.length > 0 ? (
            <>
              <Button variant="secondary" size="md" onClick={() => navigate('/msi')}>
                <Icon name="Layers" className="size-3.5" />
                Compras MSI
              </Button>
              <Button variant="primary" size="md" onClick={() => openNewCharge()}>
                <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
                Registrar cargo
              </Button>
            </>
          ) : (
            <Button variant="primary" size="md" onClick={() => navigate('/cuentas')}>
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Añadir tarjeta en Cuentas
            </Button>
          )
        }
      />

      {overview.cards.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Icon name="CreditCard" className="size-5" />}
            title="No tienes tarjetas de crédito registradas"
            description="Crea una cuenta de tipo Tarjeta de crédito en Cuentas para controlar aquí tus cortes, días libres de interés, utilización y estados de cuenta."
            action={
              <Button variant="primary" size="sm" onClick={() => navigate('/cuentas')}>
                Ir a Cuentas
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          {/* 1 · Panel consolidado */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiBox
              label="Total a pagar"
              value={<Money value={overview.totalPayable} decimals />}
              hint={
                overview.nextDue
                  ? `${overview.nextDue.account.name} · ${
                      overview.nextDue.daysLeft < 0
                        ? `venció hace ${Math.abs(overview.nextDue.daysLeft)}d`
                        : overview.nextDue.daysLeft === 0
                          ? 'vence hoy'
                          : `vence en ${overview.nextDue.daysLeft}d`
                    }`
                  : 'Sin cortes cerrados pendientes'
              }
              icon="Receipt"
              tone={overview.totalOverdue > 0 ? 'negative' : overview.totalPayable > 0 ? 'accent' : 'neutral'}
            />
            <KpiBox
              label="En curso (este ciclo)"
              value={<Money value={overview.totalInProgress} decimals />}
              hint="cargos desde el último corte"
              icon="Activity"
            />
            <KpiBox
              label="Crédito disponible"
              value={
                overview.totalLimit > 0 ? (
                  <Money value={overview.totalAvailable} />
                ) : (
                  '—'
                )
              }
              hint={
                overview.totalLimit > 0 ? (
                  <>
                    límite total <Money value={overview.totalLimit} />
                  </>
                ) : (
                  'Configura un límite en tus tarjetas'
                )
              }
              icon="ShieldCheck"
              tone="positive"
            />
            <KpiBox
              label="Uso global de línea"
              value={
                overview.globalUtilizationPct !== null
                  ? formatPercent(overview.globalUtilizationPct, 0)
                  : '—'
              }
              hint={
                overview.globalUtilizationPct === null
                  ? 'Sin límite definido'
                  : overview.globalUtilizationPct < 30
                    ? 'Uso óptimo (< 30 %)'
                    : overview.globalUtilizationPct <= 70
                      ? 'Uso moderado (30–70 %)'
                      : 'Uso alto (> 70 %)'
              }
              icon="Scale"
              tone={
                overview.globalUtilizationPct === null
                  ? 'neutral'
                  : overview.globalUtilizationPct > 70
                    ? 'negative'
                    : overview.globalUtilizationPct >= 30
                      ? 'warning'
                      : 'positive'
              }
            />
          </div>

          {/* 2 · Estrategia: Mejor tarjeta hoy + Tarjetas individuales */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Panel className="overflow-hidden xl:col-span-2">
              <PanelHeader
                title="Tus tarjetas y uso del crédito"
                subtitle="Desglose de saldo al corte, periodo actual y MSI comprometidos"
              />
              <div className="divide-y divide-line/70 border-t border-line">
                {overview.cards.map((card) => (
                  <div key={card.account.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border"
                          style={{
                            backgroundColor: `${card.account.color}16`,
                            borderColor: `${card.account.color}30`,
                            color: card.account.color,
                          }}
                        >
                          <Icon name="CreditCard" className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[13.5px] font-semibold text-fg">
                              {card.account.name}
                            </p>
                            {card.utilizationPct !== null ? (
                              <Badge tone={card.utilizationTone}>
                                {formatPercent(card.utilizationPct, 0)} uso
                              </Badge>
                            ) : null}
                            {card.overdue > 0 ? (
                              <Badge tone="negative">
                                Atrasado <Money value={card.overdue} />
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-fg-subtle">
                            {card.account.institution} · Corte día {card.cycle.cutoffDay} · Vence día{' '}
                            {card.cycle.dueDay}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {card.payableNow > 0 ? (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openPayCard(card)}
                          >
                            <Icon name="ArrowLeftRight" className="size-3.5" />
                            Pagar <Money value={card.payableNow} decimals />
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setConfiguring(card)}
                        >
                          <Icon name="SlidersHorizontal" className="size-3.5" />
                          Ajustar
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => jumpToStatements(card.account.id)}
                        >
                          Estado
                        </Button>
                      </div>
                    </div>

                    {card.utilizationPct !== null ? (
                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-fg-subtle">
                          <span>
                            Deuda total <strong className="text-fg tabular"><Money value={card.totalDebt} /></strong>
                          </span>
                          <span className="tabular">
                            Disponible <strong className="text-fg tabular"><Money value={card.availableCredit ?? 0} /></strong> de{' '}
                            <Money value={card.creditLimit ?? 0} />
                          </span>
                        </div>
                        <Progress
                          value={card.utilizationPct}
                          tone={card.utilizationTone}
                          height="h-1.5"
                        />
                      </div>
                    ) : null}

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <MiniStat
                        label="A pagar al corte"
                        value={<Money value={card.payableNow} decimals />}
                        sub={
                          card.summary.dueDate
                            ? `vence ${formatDate(card.summary.dueDate, 'short')}`
                            : 'sin pendientes'
                        }
                        highlight={card.payableNow > 0}
                      />
                      <MiniStat
                        label="En curso (contado)"
                        value={<Money value={card.inProgressRegular} decimals />}
                        sub={`corta ${formatDate(card.currentPeriod.cutoff, 'short')}`}
                      />
                      <MiniStat
                        label="En curso (MSI)"
                        value={<Money value={card.inProgressMsi} decimals />}
                        sub="cuotas de este corte"
                      />
                      <MiniStat
                        label="MSI por facturar"
                        value={<Money value={card.futureMsi} />}
                        sub="periodos siguientes"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>

            <div className="space-y-4">
              {overview.bestCardToBuy ? (
                <Panel className="overflow-hidden border-positive/30">
                  <PanelHeader
                    title="¿Con qué tarjeta comprar hoy?"
                    subtitle="Más días libres de interés hasta el vencimiento"
                    icon={
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-positive-soft text-positive">
                        <Icon name="Sparkles" className="size-4" />
                      </span>
                    }
                  />
                  <div className="space-y-3 border-t border-line px-5 py-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[15px] font-semibold text-fg">
                          {overview.bestCardToBuy.account.name}
                        </p>
                        <p className="text-[11.5px] text-fg-subtle">
                          {overview.bestCardToBuy.account.institution}
                        </p>
                      </div>
                      <Badge tone="positive">
                        {overview.bestCardToBuy.daysToDue} días de plazo
                      </Badge>
                    </div>
                    <p className="text-[12px] leading-relaxed text-fg-muted">
                      Si compras hoy, entra en el corte del{' '}
                      <strong className="text-fg">
                        {formatDate(overview.bestCardToBuy.currentPeriod.cutoff, 'medium')}
                      </strong>{' '}
                      ({overview.bestCardToBuy.daysToCutoff} días) y lo pagarías hasta el{' '}
                      <strong className="text-fg">
                        {formatDate(overview.bestCardToBuy.currentPeriod.due, 'medium')}
                      </strong>
                      .
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => openNewCharge(overview.bestCardToBuy)}
                    >
                      <Icon name="Plus" className="size-3.5" />
                      Registrar gasto en {overview.bestCardToBuy.account.name}
                    </Button>
                  </div>
                </Panel>
              ) : null}

              <Panel className="overflow-hidden">
                <PanelHeader
                  title="Calendario de cortes y pagos"
                  subtitle="Próximas fechas clave"
                />
                <ul className="divide-y divide-line/60 border-t border-line px-4 pb-2">
                  {overview.cards
                    .slice()
                    .sort((a, b) => a.daysToCutoff - b.daysToCutoff)
                    .map((card) => (
                      <li key={card.account.id} className="flex items-center justify-between gap-3 py-2.5 text-[12px]">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate font-medium text-fg">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: card.account.color }}
                            />
                            {card.account.name}
                          </p>
                          <p className="text-[11px] text-fg-subtle">
                            Corta en {card.daysToCutoff}d ({formatDate(card.currentPeriod.cutoff, 'short')})
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-medium text-fg tabular">
                            {card.daysToDue}d plazo
                          </p>
                          <p className="text-[10.5px] text-fg-subtle">
                            vence {formatDate(card.currentPeriod.due, 'short')}
                          </p>
                        </div>
                      </li>
                    ))}
                </ul>
              </Panel>
            </div>
          </div>

          {/* 3 · Simulador de Pago Total vs Pago Parcial / Mínimo */}
          {simCard ? (
            <Panel className="overflow-hidden">
              <PanelHeader
                title="Simulador: pago para no generar intereses vs. pago parcial"
                subtitle="Calcula el costo real en intereses si no liquidas el total del corte"
                action={
                  <Link to="/msi" className="text-[11.5px] font-medium text-accent hover:underline">
                    ¿Quieres diferir a MSI?
                  </Link>
                }
              />
              <div className="grid gap-4 border-t border-line p-5 lg:grid-cols-3">
                <div className="grid gap-3 sm:grid-cols-3 lg:col-span-2">
                  <Field label="Tarjeta" htmlFor="sim-card-select">
                    <Select
                      id="sim-card-select"
                      value={simCard.account.id}
                      onChange={(e) => setSimCardId(e.target.value)}
                    >
                      {overview.cards.map((card) => (
                        <option key={card.account.id} value={card.account.id}>
                          {card.account.name}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field
                    label="Cuánto piensas pagar"
                    htmlFor="sim-card-pay"
                    hint={
                      simBaseBalance > 0
                        ? `Saldo referencia: ${formatDate(simCard.summary.dueDate ?? today, 'short')}`
                        : 'Esta tarjeta no tiene deuda pendiente'
                    }
                  >
                    <Input
                      id="sim-card-pay"
                      value={simPayment}
                      onChange={(e) => setSimPayment(e.target.value)}
                      inputMode="decimal"
                      placeholder="0,00"
                    />
                  </Field>

                  <Field
                    label="Tasa anual (TIN %)"
                    htmlFor="sim-card-rate"
                    hint={simCard.hasCustomRate ? 'Tasa de la tarjeta' : 'Estimada 36 % (configurable)'}
                  >
                    <Input
                      id="sim-card-rate"
                      value={simRate}
                      onChange={(e) => setSimRate(e.target.value)}
                      inputMode="decimal"
                      placeholder="36"
                    />
                  </Field>

                  {simBaseBalance > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 sm:col-span-3">
                      <span className="text-[11px] text-fg-subtle">Atajos:</span>
                      <button
                        type="button"
                        onClick={() => setSimPayment(String(simBaseBalance))}
                        className="rounded-md border border-positive/30 bg-positive-soft px-2 py-0.5 text-[11px] font-medium text-positive hover:bg-positive/20"
                      >
                        Sin intereses (<Money value={simBaseBalance} decimals />)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSimPayment(String(Math.round(simBaseBalance * 0.5 * 100) / 100))
                        }
                        className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg"
                      >
                        50 % (<Money value={simBaseBalance * 0.5} decimals />)
                      </button>
                      {simCard.estimatedMinPayment > 0 ? (
                        <button
                          type="button"
                          onClick={() => setSimPayment(String(simCard.estimatedMinPayment))}
                          className="rounded-md border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning"
                        >
                          Mínimo est. (<Money value={simCard.estimatedMinPayment} decimals />)
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="rounded-xl border border-line bg-surface-2/60 p-4">
                  {!simResult ? (
                    <p className="text-[12.5px] text-fg-subtle">
                      Esta tarjeta está en ceros; no generará intereses este periodo.
                    </p>
                  ) : simResult.avoidsInterest ? (
                    <div className="space-y-1.5">
                      <Badge tone="positive">0 intereses generados</Badge>
                      <p className="text-[13px] font-medium text-fg">
                        Pagas el total (<Money value={simResult.statementBalance} decimals />) y conservas tu periodo de gracia.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Badge tone="warning">Genera intereses</Badge>
                        <span className="text-[11px] text-fg-subtle tabular">
                          Resto <Money value={simResult.unpaidBalance} decimals />
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <p className="text-[10px] text-fg-subtle uppercase">Interés próx. mes</p>
                          <p className="text-[16px] font-semibold text-negative tabular">
                            +<Money value={simResult.monthlyInterest} decimals />
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-fg-subtle uppercase">Con ese pago fijo</p>
                          <p className="text-[14px] font-semibold text-fg tabular">
                            {simResult.neverPaysOff
                              ? 'No se liquida'
                              : `${simResult.monthsToPayoff} ${simResult.monthsToPayoff === 1 ? 'mes' : 'meses'}`}
                          </p>
                          {!simResult.neverPaysOff ? (
                            <p className="text-[10.5px] text-fg-subtle tabular">
                              +<Money value={simResult.totalInterestPaid} /> total en intereses
                            </p>
                          ) : (
                            <p className="text-[10.5px] text-negative">
                              El pago no cubre el interés mensual
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Panel>
          ) : null}

          {/* 4 · Visor amplio de Estados de Cuenta y Conversión a MSI */}
          {activeCard ? (
            <div ref={statementsRef}>
              <Panel className="overflow-hidden">
                <PanelHeader
                  title={`Estados de cuenta · ${activeCard.account.name}`}
                  subtitle="Desglose por corte entre compras de contado, cuotas MSI y devoluciones. Convierte cualquier cargo de contado a MSI."
                  action={
                    overview.cards.length > 1 ? (
                      <Select
                        value={activeCard.account.id}
                        onChange={(e) => setSelectedCardId(e.target.value)}
                        className="h-8.5 w-auto min-w-[160px]"
                      >
                        {overview.cards.map((card) => (
                          <option key={card.account.id} value={card.account.id}>
                            {card.account.name}
                          </option>
                        ))}
                      </Select>
                    ) : undefined
                  }
                />

                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-line bg-surface-2/40 px-4 py-2.5">
                  <Segmented
                    value={statementFilter}
                    onChange={setStatementFilter}
                    options={[
                      { value: 'all', label: 'Todos' },
                      { value: 'open', label: 'En curso' },
                      { value: 'pending', label: 'Pendientes' },
                      { value: 'paid', label: 'Pagados' },
                      { value: 'future', label: 'Futuros' },
                    ]}
                  />
                  <span className="text-[11.5px] text-fg-subtle">
                    Corte día {activeCard.cycle.cutoffDay} · vence día {activeCard.cycle.dueDay}
                  </span>
                </div>

                {visibleStatements.length === 0 ? (
                  <EmptyState
                    icon={<Icon name="Receipt" className="size-5" />}
                    title="Sin periodos en este filtro"
                    description="Prueba otro estado o registra un movimiento en esta tarjeta."
                  />
                ) : (
                  <div className="divide-y divide-line/70">
                    {visibleStatements.map((statement) => {
                      const isExpanded = expandedPeriodId === statement.period.id;
                      const msiSum = statement.items
                        .filter((i) => i.installment)
                        .reduce((acc, i) => acc + i.amount, 0);
                      const regularSum = statement.charges - msiSum;

                      return (
                        <div key={statement.period.id}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPeriodId(isExpanded ? null : statement.period.id)
                            }
                            className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-hover/50"
                          >
                            <Icon
                              name="ChevronRight"
                              className={cn(
                                'size-4 shrink-0 text-fg-subtle transition-transform',
                                isExpanded && 'rotate-90',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13px] font-medium text-fg">
                                  Corte {formatDate(statement.period.cutoff, 'medium')}
                                </span>
                                {statement.status === 'open' ? (
                                  <Badge tone="accent">En curso</Badge>
                                ) : statement.status === 'future' ? (
                                  <Badge tone="neutral">Futuro</Badge>
                                ) : statement.settled ? (
                                  <Badge tone="positive">Pagado</Badge>
                                ) : (
                                  <Badge tone="warning">Pendiente</Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-fg-subtle">
                                {statement.items.length} movimientos · vence{' '}
                                {formatDate(statement.period.due, 'medium')}
                                {msiSum > 0 ? (
                                  <>
                                    {' '}
                                    · Contado <Money value={regularSum} /> · MSI <Money value={msiSum} />
                                  </>
                                ) : null}
                              </p>
                            </div>

                            <div className="shrink-0 text-right">
                              <p className="text-[13.5px] font-semibold text-fg tabular">
                                <Money value={statement.charges} decimals />
                              </p>
                              {statement.status === 'closed' && !statement.settled ? (
                                <p className="text-[11px] text-warning tabular">
                                  pendiente <Money value={statement.pending} decimals />
                                </p>
                              ) : statement.paid > 0 ? (
                                <p className="text-[11px] text-positive tabular">
                                  pagado <Money value={statement.paid} decimals />
                                </p>
                              ) : null}
                            </div>
                          </button>

                          {isExpanded ? (
                            <div className="border-t border-line/70 bg-surface-2/40">
                              {statement.items.length === 0 ? (
                                <p className="px-4 py-3 pl-11 text-[12px] text-fg-subtle">
                                  Sin cargos en este periodo.
                                </p>
                              ) : (
                                <ul className="divide-y divide-line/50">
                                  {statement.items.map((item) => {
                                    const tx = item.transactionId ? txMap.get(item.transactionId) : undefined;
                                    const cat = tx?.categoryId ? categories.get(tx.categoryId) : null;
                                    const canDefer =
                                      !!tx &&
                                      item.kind === 'charge' &&
                                      !item.installment &&
                                      tx.type === 'expense' &&
                                      item.amount > 0;

                                    return (
                                      <li
                                        key={item.key}
                                        className="flex flex-wrap items-center gap-3 px-4 py-2 pl-11"
                                      >
                                        <span className="w-16 shrink-0 text-[11px] text-fg-subtle tabular">
                                          {formatDate(item.date, 'short')}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="flex flex-wrap items-center gap-1.5 truncate text-[12.5px] text-fg">
                                            <span className="truncate font-medium">{item.description}</span>
                                            {item.installment ? (
                                              <Badge tone="accent" className="px-1 py-0 text-[9.5px]">
                                                Cuota {item.installment.index}/{item.installment.total}
                                              </Badge>
                                            ) : item.kind === 'refund' ? (
                                              <Badge tone="positive" className="px-1 py-0 text-[9.5px]">
                                                Devolución
                                              </Badge>
                                            ) : null}
                                          </p>
                                          {cat ? (
                                            <p className="text-[10.5px] text-fg-subtle">{cat.name}</p>
                                          ) : null}
                                        </div>

                                        <div className="flex shrink-0 items-center gap-2">
                                          {canDefer ? (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setDeferringTx(tx);
                                                setDeferMonths(6);
                                              }}
                                              className="rounded-md border border-line bg-surface px-2 py-0.5 text-[10.5px] font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent"
                                            >
                                              Diferir a MSI
                                            </button>
                                          ) : null}
                                          {tx ? (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingTx(tx);
                                                setTxDialogOpen(true);
                                              }}
                                              className="flex size-6.5 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg"
                                              aria-label={`Editar ${item.description}`}
                                            >
                                              <Icon name="Pencil" className="size-3" />
                                            </button>
                                          ) : null}
                                          <span
                                            className={cn(
                                              'min-w-[76px] text-right text-[12.5px] font-semibold tabular',
                                              item.amount < 0 ? 'text-positive' : 'text-fg',
                                            )}
                                          >
                                            <Money value={item.amount} decimals />
                                          </span>
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </div>
          ) : null}
        </>
      )}

      <TransactionDialog
        open={txDialogOpen}
        onClose={() => {
          setTxDialogOpen(false);
          setEditingTx(null);
          setTxPreset({});
        }}
        transaction={editingTx}
        defaultType={txPreset.type ?? 'expense'}
        defaultAccountId={txPreset.accountId}
        defaultTransferAccountId={txPreset.transferAccountId}
        defaultAmount={txPreset.amount}
        defaultDescription={txPreset.description}
      />

      {/* Modal convertir gasto de contado a MSI */}
      <Modal
        open={!!deferringTx}
        onClose={() => setDeferringTx(null)}
        title="Diferir compra a MSI"
        description={deferringTx ? `${deferringTx.description}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setDeferringTx(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                if (!deferringTx) return;
                updateTransaction(deferringTx.id, { financing: { months: deferMonths } });
                notify(`Compra diferida a ${deferMonths} MSI`);
                setDeferringTx(null);
              }}
            >
              Aplicar {deferMonths} MSI
            </Button>
          </>
        }
      >
        {deferringTx ? (
          <div className="space-y-3">
            <p className="text-[12.5px] text-fg-muted">
              Importe total: <strong className="text-fg tabular"><Money value={deferringTx.amount} decimals /></strong>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {FINANCING_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDeferMonths(m)}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors',
                    deferMonths === m
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-2 text-fg-subtle hover:text-fg',
                  )}
                >
                  {m} meses
                </button>
              ))}
            </div>
            <div className="rounded-xl border border-line bg-surface-2/60 p-3">
              <p className="text-[12px] text-fg-muted">
                Quedarán <strong className="text-fg">{deferMonths} cuotas</strong> de{' '}
                <strong className="text-accent tabular">
                  <Money value={deferringTx.amount / deferMonths} decimals />
                </strong>{' '}
                al mes desde su periodo de corte original.
              </p>
            </div>
          </div>
        ) : null}
      </Modal>

      <CardConfigModal
        card={configuring}
        onClose={() => setConfiguring(null)}
        onSave={(patch) => {
          if (!configuring) return;
          updateAccount(configuring.account.id, patch);
          notify('Condiciones de tarjeta actualizadas');
          setConfiguring(null);
        }}
      />
    </div>
  );
}

function KpiBox({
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
  tone?: 'neutral' | 'positive' | 'warning' | 'negative' | 'accent';
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-positive'
      : tone === 'warning'
        ? 'text-warning'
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

function MiniStat({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: React.ReactNode;
  sub: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-lg border px-2.5 py-2',
        highlight ? 'border-accent/30 bg-accent-soft/40' : 'border-line bg-surface-2/50',
      )}
    >
      <p className="text-[10px] tracking-[0.03em] text-fg-subtle uppercase">{label}</p>
      <p className="mt-0.5 text-[13px] font-semibold text-fg tabular">{value}</p>
      <p className="truncate text-[10px] text-fg-subtle">{sub}</p>
    </div>
  );
}

function CardConfigModal({
  card,
  onClose,
  onSave,
}: {
  card: CardAnalysis | null;
  onClose: () => void;
  onSave: (patch: Partial<Account>) => void;
}) {
  const [limit, setLimit] = useState('');
  const [cutoff, setCutoff] = useState('20');
  const [due, setDue] = useState('10');
  const [rate, setRate] = useState('');
  const [minPct, setMinPct] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!card) return;
    setLimit(card.creditLimit ? String(card.creditLimit) : '');
    setCutoff(String(card.cycle.cutoffDay));
    setDue(String(card.cycle.dueDay));
    setRate(card.account.cardTerms?.annualRate ? String(card.account.cardTerms.annualRate) : '');
    setMinPct(card.account.cardTerms?.minPaymentPct ? String(card.account.cardTerms.minPaymentPct) : '');
    setError('');
  }, [card]);

  if (!card) return null;

  const submit = () => {
    const cutoffDay = Math.round(Number(cutoff));
    const dueDay = Math.round(Number(due));
    if (!(cutoffDay >= 1 && cutoffDay <= 31) || !(dueDay >= 1 && dueDay <= 31)) {
      setError('Los días de corte y vencimiento deben estar entre 1 y 31.');
      return;
    }
    const parsedLimit = Number(limit.replace(',', '.'));
    const parsedRate = Number(rate.replace(',', '.'));
    const parsedMin = Number(minPct.replace(',', '.'));

    onSave({
      creditLimit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
      cycle: { cutoffDay, dueDay },
      cardTerms:
        (Number.isFinite(parsedRate) && parsedRate > 0) ||
        (Number.isFinite(parsedMin) && parsedMin > 0)
          ? {
              annualRate: Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : undefined,
              minPaymentPct: Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : undefined,
            }
          : null,
    });
  };

  return (
    <Modal
      open={!!card}
      onClose={onClose}
      title={`Configurar · ${card.account.name}`}
      description="Ciclo de corte, límite de crédito y condiciones para simular intereses."
      size="sm"
      footer={
        <>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="md" onClick={submit}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Día de corte" htmlFor="cfg-cutoff">
            <Input
              id="cfg-cutoff"
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Día de vencimiento" htmlFor="cfg-due">
            <Input
              id="cfg-due"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Límite de crédito" htmlFor="cfg-limit" className="sm:col-span-2">
            <Input
              id="cfg-limit"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              inputMode="decimal"
              placeholder="3000"
            />
          </Field>
          <Field label="Tasa anual (TIN %)" htmlFor="cfg-rate" hint="Opcional · ej. 36">
            <Input
              id="cfg-rate"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              inputMode="decimal"
              placeholder="36"
            />
          </Field>
          <Field label="Pago mínimo (%)" htmlFor="cfg-min" hint="Opcional · ej. 5">
            <Input
              id="cfg-min"
              value={minPct}
              onChange={(e) => setMinPct(e.target.value)}
              inputMode="decimal"
              placeholder="5"
            />
          </Field>
        </div>
        {error ? (
          <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12px] text-negative">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
