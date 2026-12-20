import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '@/lib/store';
import type { Transaction } from '@/lib/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, EmptyState } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Badge } from '@/components/ui/Primitives';
import { TransactionRow } from '@/components/transactions/TransactionRow';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';
import { ImportCsvDialog } from '@/components/transactions/ImportCsvDialog';
import { useToast } from '@/components/ui/Toast';
import { downloadFile, toCSV } from '@/lib/download';
import { formatDate, monthKey, monthKeyOf, monthLabel } from '@/lib/format';
import { interestForMonth } from '@/lib/interest';
import { cn } from '@/lib/utils';

type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

const PAGE_SIZE = 30;

export function TransactionsPage() {
  const { state, bulkCategorize, deleteTransaction } = useStore();
  const { notify } = useToast();
  const [params, setParams] = useSearchParams();

  const [query, setQuery] = useState(params.get('q') ?? '');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sort, setSort] = useState<SortKey>('date-desc');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    const incoming = params.get('q') ?? '';
    setQuery(incoming);
    if (incoming) {
      const next = new URLSearchParams(params);
      next.delete('q');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPage(1);
  }, [query, accountFilter, categoryFilter, typeFilter, monthFilter, tagFilter, sort]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const tx of state.transactions) {
      for (const tag of tx.tags ?? []) set.add(tag);
    }
    return [...set].sort();
  }, [state.transactions]);

  const months = useMemo(() => {
    const keys = new Set(state.transactions.map((tx) => monthKey(tx.date)));
    keys.add(monthKeyOf(new Date()));
    return [...keys].sort().reverse();
  }, [state.transactions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const accountMap = new Map(state.accounts.map((account) => [account.id, account.name]));
    const categoryMap = new Map(state.categories.map((category) => [category.id, category.name]));

    const list = state.transactions.filter((tx) => {
      if (accountFilter !== 'all' && tx.accountId !== accountFilter) return false;
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (monthFilter !== 'all' && monthKey(tx.date) !== monthFilter) return false;
      if (tagFilter !== 'all' && !(tx.tags ?? []).includes(tagFilter)) return false;
      if (categoryFilter === 'none' && tx.categoryId) return false;
      if (categoryFilter !== 'all' && categoryFilter !== 'none') {
        const inSplit = tx.splits?.some((s) => s.categoryId === categoryFilter);
        if (tx.categoryId !== categoryFilter && !inSplit) return false;
      }
      if (!q) return true;
      const haystack = `${tx.description} ${tx.merchant} ${tx.notes ?? ''} ${(tx.tags ?? []).join(' ')} ${
        accountMap.get(tx.accountId) ?? ''
      } ${categoryMap.get(tx.categoryId ?? '') ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });

    return list.sort((a, b) => {
      switch (sort) {
        case 'date-asc':
          return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
        case 'amount-desc':
          return b.amount - a.amount;
        case 'amount-asc':
          return a.amount - b.amount;
        default:
          return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
      }
    });
  }, [
    state.transactions,
    state.accounts,
    state.categories,
    query,
    accountFilter,
    categoryFilter,
    typeFilter,
    monthFilter,
    tagFilter,
    sort,
  ]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amount;
      else if (tx.type === 'expense') expense += tx.amount;
    }
    return { income, expense, net: income - expense };
  }, [filtered]);

  const interestMonth = useMemo(
    () => interestForMonth(state, monthKeyOf(new Date())),
    [state],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const isGroupedByDate = sort === 'date-desc' || sort === 'date-asc';

  const groups = useMemo(() => {
    if (!isGroupedByDate) return null;
    const map = new Map<string, Transaction[]>();
    for (const tx of paginated) {
      const bucket = map.get(tx.date);
      if (bucket) bucket.push(tx);
      else map.set(tx.date, [tx]);
    }
    return [...map.entries()];
  }, [paginated, isGroupedByDate]);

  const activeFilters =
    (query ? 1 : 0) +
    (accountFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0) +
    (monthFilter !== 'all' ? 1 : 0) +
    (tagFilter !== 'all' ? 1 : 0);

  const clearFilters = () => {
    setQuery('');
    setAccountFilter('all');
    setCategoryFilter('all');
    setTypeFilter('all');
    setMonthFilter('all');
    setTagFilter('all');
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => {
      if (prev.size === paginated.length && paginated.every((tx) => prev.has(tx.id))) {
        return new Set();
      }
      return new Set(paginated.map((tx) => tx.id));
    });
  };

  const bulkDelete = () => {
    for (const id of selected) deleteTransaction(id);
    notify(`${selected.size} movimientos eliminados`, 'info');
    setSelected(new Set());
  };

  const exportCSV = () => {
    const accountMap = new Map(state.accounts.map((account) => [account.id, account.name]));
    const categoryMap = new Map(state.categories.map((category) => [category.id, category.name]));
    const rows: Array<Array<string | number>> = [
      ['Fecha', 'Descripción', 'Comercio', 'Cuenta', 'Categoría', 'Tipo', 'Importe'],
      ...filtered.map((tx) => [
        tx.date,
        tx.description,
        tx.merchant,
        accountMap.get(tx.accountId) ?? '',
        categoryMap.get(tx.categoryId ?? '') ?? 'Sin categoría',
        tx.type === 'expense' ? 'Gasto' : tx.type === 'income' ? 'Ingreso' : 'Transferencia',
        tx.type === 'income' ? tx.amount : -tx.amount,
      ]),
    ];
    downloadFile(`vaulta-transacciones-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows), 'text/csv');
    notify('CSV exportado');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`${filtered.length} de ${state.transactions.length} movimientos`}
        title="Transacciones"
        description="Busca, filtra y categoriza cada movimiento. Los cambios se guardan al instante."
        actions={
          <>
            <Button variant="secondary" size="md" onClick={() => setImportOpen(true)}>
              <Icon name="Upload" className="size-3.5" />
              Importar CSV
            </Button>
            <Button variant="secondary" size="md" onClick={exportCSV}>
              <Icon name="Download" className="size-3.5" />
              Exportar
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
              Nuevo
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-line bg-surface px-4 py-2.5">
          <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Ingresos</p>
          <p className="text-[15px] font-semibold text-positive tabular">
            <Money value={totals.income} />
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-4 py-2.5">
          <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Gastos</p>
          <p className="text-[15px] font-semibold text-negative tabular">
            <Money value={totals.expense} />
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-4 py-2.5">
          <p className="text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">Neto</p>
          <p
            className={cn(
              'text-[15px] font-semibold tabular',
              totals.net >= 0 ? 'text-positive' : 'text-negative',
            )}
          >
            <Money value={totals.net} />
          </p>
        </div>
      </div>

      {interestMonth > 0 ? (
        <p className="flex flex-wrap items-center gap-1.5 px-1 text-[11.5px] text-fg-subtle">
          <Icon name="Coins" className="size-3.5 text-positive" />
          Los intereses de ahorro no son movimientos: este mes has generado
          <span className="font-medium text-positive tabular">
            +<Money value={interestMonth} />
          </span>
          en cuentas, que no aparecen en esta lista.
        </p>
      ) : null}

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
          <div className="relative min-w-[180px] flex-1">
            <Icon
              name="Search"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por descripción, comercio o nota…"
              className="pl-8"
            />
          </div>
          <Select
            value={monthFilter}
            onChange={(event) => setMonthFilter(event.target.value)}
            className="w-auto min-w-[128px]"
          >
            <option value="all">Todos los meses</option>
            {months.map((key) => (
              <option key={key} value={key}>
                {monthLabel(key, 'long')}
              </option>
            ))}
          </Select>
          <Select
            value={accountFilter}
            onChange={(event) => setAccountFilter(event.target.value)}
            className="w-auto min-w-[120px]"
          >
            <option value="all">Todas las cuentas</option>
            {state.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
          <Select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            className="w-auto min-w-[124px]"
          >
            <option value="all">Todas las categorías</option>
            <option value="none">Sin categoría</option>
            {state.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
          <Select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className="w-auto min-w-[104px]"
          >
            <option value="all">Todo tipo</option>
            <option value="expense">Gastos</option>
            <option value="income">Ingresos</option>
            <option value="transfer">Transferencias</option>
          </Select>
          {allTags.length > 0 ? (
            <Select
              value={tagFilter}
              onChange={(event) => setTagFilter(event.target.value)}
              className="w-auto min-w-[116px]"
            >
              <option value="all">Todas las etiquetas</option>
              {allTags.map((tag) => (
                <option key={tag} value={tag}>
                  #{tag}
                </option>
              ))}
            </Select>
          ) : null}
          <Select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="w-auto min-w-[116px]"
          >
            <option value="date-desc">Más recientes</option>
            <option value="date-asc">Más antiguos</option>
            <option value="amount-desc">Mayor importe</option>
            <option value="amount-asc">Menor importe</option>
          </Select>
          {activeFilters > 0 ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <Icon name="X" className="size-3.5" />
              Limpiar ({activeFilters})
            </Button>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-4 py-1.5">
          <label className="flex items-center gap-2 text-[11.5px] text-fg-subtle">
            <input
              type="checkbox"
              checked={paginated.length > 0 && paginated.every((tx) => selected.has(tx.id))}
              onChange={toggleAll}
              className="size-3.5 cursor-pointer accent-[var(--accent)]"
              aria-label="Seleccionar página"
            />
            Seleccionar página
          </label>
          <span className="text-[11.5px] text-fg-subtle">
            Página {currentPage} de {pageCount}
          </span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Icon name="ListFilter" className="size-5" />}
            title="Ningún movimiento coincide"
            description="Prueba a quitar algún filtro o busca otra cosa."
            action={
              activeFilters > 0 ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Limpiar filtros
                </Button>
              ) : undefined
            }
          />
        ) : groups ? (
          <div>
            {groups.map(([date, txs]) => {
              const dayNet = txs.reduce(
                (acc, tx) => acc + (tx.type === 'income' ? tx.amount : tx.type === 'expense' ? -tx.amount : 0),
                0,
              );
              return (
                <div key={date}>
                  <div className="flex items-center justify-between gap-3 border-y border-line/70 bg-surface-2/40 px-4 py-1 first:border-t-0">
                    <span className="text-[10.5px] font-medium tracking-[0.03em] text-fg-subtle uppercase">
                      {formatDate(date, 'long')}
                    </span>
                    <span
                      className={cn(
                        'text-[10.5px] font-medium tabular',
                        dayNet > 0 ? 'text-positive' : dayNet < 0 ? 'text-fg-muted' : 'text-fg-subtle',
                      )}
                    >
                      {dayNet > 0 ? '+' : ''}
                      <Money value={dayNet} />
                    </span>
                  </div>
                  <div className="divide-y divide-line/60">
                    {txs.map((tx) => (
                      <TransactionRow
                        key={tx.id}
                        tx={tx}
                        selected={selected.has(tx.id)}
                        onToggleSelect={() => toggleSelected(tx.id)}
                        onClick={() => {
                          setEditing(tx);
                          setDialogOpen(true);
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-line/60">
            {paginated.map((tx) => (
              <TransactionRow
                key={tx.id}
                tx={tx}
                selected={selected.has(tx.id)}
                onToggleSelect={() => toggleSelected(tx.id)}
                onClick={() => {
                  setEditing(tx);
                  setDialogOpen(true);
                }}
              />
            ))}
          </div>
        )}

        {pageCount > 1 ? (
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
            <span className="text-[11.5px] text-fg-subtle">
              Mostrando {(currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, filtered.length)} de {filtered.length}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="icon-sm"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
                aria-label="Página anterior"
              >
                <Icon name="ChevronLeft" className="size-3.5" />
              </Button>
              <Button
                variant="secondary"
                size="icon-sm"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
                aria-label="Página siguiente"
              >
                <Icon name="ChevronRight" className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </Panel>

      {selected.size > 0 ? (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="animate-pop flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 shadow-pop">
            <Badge tone="accent">{selected.size} seleccionados</Badge>
            <Select
              value=""
              onChange={(event) => {
                const value = event.target.value;
                if (!value) return;
                if (value === '__delete__') {
                  bulkDelete();
                  return;
                }
                bulkCategorize([...selected], value === 'none' ? null : value);
                notify(`${selected.size} movimientos categorizados`);
                setSelected(new Set());
              }}
              className="h-8 w-auto min-w-[164px]"
            >
              <option value="">Categorizar como…</option>
              <option value="none">Sin categoría</option>
              {state.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
              <option value="__delete__">Eliminar seleccionados</option>
            </Select>
            <Button variant="ghost" size="icon-sm" onClick={() => setSelected(new Set())} aria-label="Cancelar selección">
              <Icon name="X" className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      <TransactionDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        transaction={editing}
      />

      <ImportCsvDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
}
