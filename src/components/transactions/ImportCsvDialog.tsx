import { useMemo, useRef, useState } from 'react';
import { useStore, useLookups } from '@/lib/store';
import {
  autoDetectMapping,
  parseCsvText,
  previewCsvRows,
  type AmountMode,
  type CsvMapping,
} from '@/lib/csvImport';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { Icon } from '@/components/ui/Icon';
import { Money } from '@/components/ui/Money';
import { Badge } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

export function ImportCsvDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { state, importTransactions } = useStore();
  const { categories } = useLookups();
  const { notify } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [accountId, setAccountId] = useState(state.accounts[0]?.id ?? '');
  const [mapping, setMapping] = useState<CsvMapping | null>(null);
  const [invertSign, setInvertSign] = useState(false);
  const [applyRules, setApplyRules] = useState(true);
  const [deselected, setDeselected] = useState<Set<number>>(new Set());

  const parsed = useMemo(() => parseCsvText(rawText), [rawText]);
  const effectiveAccountId = accountId || state.accounts[0]?.id || '';

  const effectiveMapping = useMemo(() => {
    if (mapping) return mapping;
    if (parsed.headers.length === 0) return null;
    return autoDetectMapping(parsed.headers);
  }, [mapping, parsed.headers]);

  const preview = useMemo(() => {
    if (!effectiveMapping || parsed.rows.length === 0) return [];
    return previewCsvRows({
      rows: parsed.rows,
      mapping: effectiveMapping,
      invertSign,
      accountId: effectiveAccountId,
      existingTransactions: state.transactions,
      rules: state.rules,
      categories: state.categories,
      applyRules,
    });
  }, [
    effectiveMapping,
    parsed.rows,
    invertSign,
    effectiveAccountId,
    state.transactions,
    state.rules,
    state.categories,
    applyRules,
  ]);

  const selectedRows = useMemo(
    () =>
      preview.filter(
        (row) => row.valid && !row.isDuplicate && !deselected.has(row.rowIndex),
      ),
    [preview, deselected],
  );

  // Permitir incluir manualmente un duplicado si el usuario lo marca explícitamente
  const [includedDuplicates, setIncludedDuplicates] = useState<Set<number>>(new Set());

  const finalRows = useMemo(
    () =>
      preview.filter((row) => {
        if (!row.valid) return false;
        if (row.isDuplicate) return includedDuplicates.has(row.rowIndex);
        return !deselected.has(row.rowIndex);
      }),
    [preview, deselected, includedDuplicates],
  );

  const duplicateCount = preview.filter((r) => r.valid && r.isDuplicate).length;
  const invalidCount = preview.filter((r) => !r.valid).length;

  const reset = () => {
    setRawText('');
    setFileName('');
    setMapping(null);
    setInvertSign(false);
    setApplyRules(true);
    setDeselected(new Set());
    setIncludedDuplicates(new Set());
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const loadFile = async (file: File) => {
    const text = await file.text();
    setFileName(file.name);
    setRawText(text);
    setMapping(null);
    setDeselected(new Set());
    setIncludedDuplicates(new Set());
  };

  const updateMap = <K extends keyof CsvMapping>(key: K, value: CsvMapping[K]) => {
    if (!effectiveMapping) return;
    setMapping({ ...effectiveMapping, [key]: value });
  };

  const toggleRow = (rowIndex: number, isDuplicate: boolean) => {
    if (isDuplicate) {
      setIncludedDuplicates((prev) => {
        const next = new Set(prev);
        if (next.has(rowIndex)) next.delete(rowIndex);
        else next.add(rowIndex);
        return next;
      });
      return;
    }
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const doImport = () => {
    if (!effectiveAccountId || finalRows.length === 0) return;
    importTransactions(
      finalRows.map((row) => ({
        accountId: effectiveAccountId,
        date: row.date,
        description: row.description,
        merchant: row.merchant,
        amount: row.amount,
        type: row.type,
        categoryId: row.categoryId,
        source: 'imported',
      })),
    );
    notify(`${finalRows.length} movimientos importados`);
    handleClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="xl"
      title="Importar extracto CSV"
      description="Sube el CSV de tu banco, revisa las columnas detectadas y evita duplicados antes de guardar."
      footer={
        <>
          {parsed.rows.length > 0 ? (
            <span className="mr-auto text-[11.5px] text-fg-subtle">
              {finalRows.length} listos · {duplicateCount} posibles duplicados · {invalidCount} omitidos
            </span>
          ) : null}
          <Button variant="ghost" size="md" onClick={handleClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={finalRows.length === 0 || !effectiveAccountId}
            onClick={doImport}
          >
            Importar {finalRows.length > 0 ? `(${finalRows.length})` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cuenta de destino" htmlFor="csv-account">
            <Select
              id="csv-account"
              value={effectiveAccountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {state.accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Archivo CSV">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                className="flex-1 justify-start"
                onClick={() => fileRef.current?.click()}
              >
                <Icon name="Upload" className="size-3.5" />
                <span className="truncate">{fileName || 'Elegir archivo .csv…'}</span>
              </Button>
              {rawText ? (
                <Button variant="ghost" size="icon" onClick={reset} aria-label="Limpiar archivo">
                  <Icon name="X" className="size-4" />
                </Button>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.txt,text/csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void loadFile(file);
                  event.target.value = '';
                }}
              />
            </div>
          </Field>
        </div>

        {parsed.headers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-surface-2/40 p-4">
            <p className="text-[12.5px] font-medium text-fg">
              O pega aquí el contenido de tu CSV
            </p>
            <p className="mt-0.5 text-[11.5px] text-fg-subtle">
              Acepta separadores por coma (,), punto y coma (;) o tabulador, y columnas separadas de Cargo/Abono.
            </p>
            <textarea
              value={rawText}
              onChange={(event) => {
                setRawText(event.target.value);
                setMapping(null);
              }}
              placeholder={'Fecha;Concepto;Importe\n2026-12-01;Mercadona;-42,50\n2026-12-01;Nomina;2800,00'}
              className="mt-2.5 h-32 w-full rounded-lg border border-line bg-surface p-2.5 font-mono text-[11.5px] text-fg placeholder:text-fg-subtle/60 focus:border-accent focus:outline-none"
            />
          </div>
        ) : effectiveMapping ? (
          <>
            <div className="rounded-xl border border-line bg-surface-2/50 p-3">
              <p className="mb-2.5 text-[11px] font-semibold tracking-[0.04em] text-fg-subtle uppercase">
                Mapeo de columnas
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Fecha">
                  <Select
                    value={String(effectiveMapping.dateCol)}
                    onChange={(e) => updateMap('dateCol', Number(e.target.value))}
                  >
                    {parsed.headers.map((h, i) => (
                      <option key={i} value={i}>{h}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Descripción">
                  <Select
                    value={String(effectiveMapping.descriptionCol)}
                    onChange={(e) => updateMap('descriptionCol', Number(e.target.value))}
                  >
                    {parsed.headers.map((h, i) => (
                      <option key={i} value={i}>{h}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Modo de importe">
                  <Select
                    value={effectiveMapping.amountMode}
                    onChange={(e) => updateMap('amountMode', e.target.value as AmountMode)}
                  >
                    <option value="single">Columna única</option>
                    <option value="split">Cargo y Abono separados</option>
                  </Select>
                </Field>
                {effectiveMapping.amountMode === 'single' ? (
                  <Field label="Importe">
                    <Select
                      value={String(effectiveMapping.amountCol)}
                      onChange={(e) => updateMap('amountCol', Number(e.target.value))}
                    >
                      {parsed.headers.map((h, i) => (
                        <option key={i} value={i}>{h}</option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <>
                    <Field label="Columna Cargo (gasto)">
                      <Select
                        value={String(effectiveMapping.debitCol)}
                        onChange={(e) => updateMap('debitCol', Number(e.target.value))}
                      >
                        {parsed.headers.map((h, i) => (
                          <option key={i} value={i}>{h}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Columna Abono (ingreso)">
                      <Select
                        value={String(effectiveMapping.creditCol)}
                        onChange={(e) => updateMap('creditCol', Number(e.target.value))}
                      >
                        {parsed.headers.map((h, i) => (
                          <option key={i} value={i}>{h}</option>
                        ))}
                      </Select>
                    </Field>
                  </>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-4 border-t border-line/70 pt-2.5 text-[12px] text-fg-muted">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={invertSign}
                    onChange={(e) => setInvertSign(e.target.checked)}
                    className="size-3.5 accent-[var(--accent)]"
                  />
                  Invertir signo (útil si tu tarjeta marca compras en positivo)
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={applyRules}
                    onChange={(e) => setApplyRules(e.target.checked)}
                    className="size-3.5 accent-[var(--accent)]"
                  />
                  Aplicar reglas de categorización ({selectedRows.filter((r) => r.categoryId).length} coincidencias)
                </label>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-line">
              <table className="w-full text-left text-[12px]">
                <thead className="sticky top-0 border-b border-line bg-surface-2 text-[10.5px] tracking-[0.04em] text-fg-subtle uppercase">
                  <tr>
                    <th className="w-8 px-3 py-2" />
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2">Descripción</th>
                    <th className="px-3 py-2">Categoría</th>
                    <th className="px-3 py-2 text-right">Importe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {preview.slice(0, 150).map((row) => {
                    const checked =
                      row.valid &&
                      (row.isDuplicate
                        ? includedDuplicates.has(row.rowIndex)
                        : !deselected.has(row.rowIndex));
                    const cat = row.categoryId ? categories.get(row.categoryId) : null;
                    return (
                      <tr
                        key={row.rowIndex}
                        className={cn(
                          'transition-colors hover:bg-surface-hover/40',
                          !row.valid && 'opacity-50',
                        )}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            disabled={!row.valid}
                            checked={checked}
                            onChange={() => toggleRow(row.rowIndex, row.isDuplicate)}
                            className="size-3.5 cursor-pointer accent-[var(--accent)]"
                            aria-label={`Seleccionar fila ${row.rowIndex + 1}`}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-fg-muted tabular">
                          {row.valid ? formatDate(row.date, 'short') : row.date}
                        </td>
                        <td className="max-w-[260px] px-3 py-2">
                          <p className="truncate font-medium text-fg">{row.description}</p>
                          {!row.valid ? (
                            <span className="text-[10.5px] text-negative">{row.error}</span>
                          ) : row.isDuplicate ? (
                            <Badge tone="warning" className="mt-0.5 text-[9.5px]">
                              Posible duplicado
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-fg-subtle">
                          {cat ? (
                            <span className="inline-flex items-center gap-1.5 text-fg-muted">
                              <span
                                className="size-1.5 rounded-full"
                                style={{ backgroundColor: cat.color }}
                              />
                              {cat.name}
                            </span>
                          ) : (
                            'Sin categoría'
                          )}
                        </td>
                        <td
                          className={cn(
                            'whitespace-nowrap px-3 py-2 text-right font-medium tabular',
                            row.type === 'income' ? 'text-positive' : 'text-fg',
                          )}
                        >
                          {row.valid ? (
                            <>
                              {row.type === 'income' ? '+' : '−'}
                              <Money value={row.amount} decimals />
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {preview.length > 150 ? (
                <p className="border-t border-line bg-surface-2 px-3 py-2 text-[11px] text-fg-subtle">
                  Mostrando las primeras 150 filas de {preview.length}. Se importarán todas las seleccionadas.
                </p>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
