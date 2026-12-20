import { useEffect, useRef, useState } from 'react';
import { useStore } from '@/lib/store';
import type { ThemeMode } from '@/lib/types';
import { CURRENCIES, formatDate, formatMoney } from '@/lib/format';
import {
  daysSinceBackup,
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
} from '@/lib/cryptoBackup';
import { PageHeader } from '@/components/layout/PageHeader';
import { Panel, PanelHeader, Divider } from '@/components/ui/Panel';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Kbd } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import { downloadFile } from '@/lib/download';
import { cn } from '@/lib/utils';

const THEMES: Array<{ value: ThemeMode; label: string; icon: string; description: string }> = [
  { value: 'light', label: 'Claro', icon: 'Sun', description: 'Fondo blanco, ideal de día' },
  { value: 'dark', label: 'Oscuro', icon: 'Moon', description: 'Contraste suave para la noche' },
  { value: 'system', label: 'Sistema', icon: 'Monitor', description: 'Sigue la preferencia del equipo' },
];

export function SettingsPage() {
  const { state, updateSettings, exportJSON, importJSON, resetDemoData, wipeData } = useStore();
  const { notify } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [encryptOpen, setEncryptOpen] = useState(false);
  const [encryptPass, setEncryptPass] = useState('');
  const [encryptConfirm, setEncryptConfirm] = useState('');
  const [encryptError, setEncryptError] = useState('');
  const [pendingEncrypted, setPendingEncrypted] = useState<string | null>(null);
  const [decryptPass, setDecryptPass] = useState('');
  const [decryptError, setDecryptError] = useState('');
  const [swReady, setSwReady] = useState(false);
  const [name, setName] = useState(state.settings.displayName);

  const { settings } = state;
  const symbol = CURRENCIES.find((currency) => currency.code === settings.currency)?.locale ?? 'es-ES';
  const backupDays = daysSinceBackup(settings.lastBackupAt);
  const needsBackupReminder =
    state.transactions.length > 0 && (backupDays === null || backupDays >= 30);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => setSwReady(!!reg?.active || !!reg?.waiting || !!reg?.installing))
      .catch(() => setSwReady(false));
  }, []);

  const doExport = () => {
    downloadFile(
      `vaulta-datos-${new Date().toISOString().slice(0, 10)}.json`,
      exportJSON(),
      'application/json',
    );
    updateSettings({ lastBackupAt: new Date().toISOString() });
    notify('Copia de seguridad descargada');
  };

  const doEncryptedExport = async () => {
    if (encryptPass.length < 4) {
      setEncryptError('Usa una contraseña de al menos 4 caracteres.');
      return;
    }
    if (encryptPass !== encryptConfirm) {
      setEncryptError('Las contraseñas no coinciden.');
      return;
    }
    try {
      const encrypted = await encryptBackup(exportJSON(), encryptPass);
      downloadFile(
        `vaulta-datos-${new Date().toISOString().slice(0, 10)}.vaulta.json`,
        encrypted,
        'application/json',
      );
      updateSettings({ lastBackupAt: new Date().toISOString() });
      setEncryptOpen(false);
      setEncryptPass('');
      setEncryptConfirm('');
      setEncryptError('');
      notify('Copia cifrada descargada');
    } catch {
      setEncryptError('No se pudo cifrar la copia en este navegador.');
    }
  };

  const doImport = async (file: File) => {
    const text = await file.text();
    if (isEncryptedBackup(text)) {
      setPendingEncrypted(text);
      setDecryptPass('');
      setDecryptError('');
      return;
    }
    if (importJSON(text)) notify('Datos importados correctamente');
    else notify('El archivo no tiene un formato válido', 'error');
  };

  const doDecryptImport = async () => {
    if (!pendingEncrypted) return;
    try {
      const plain = await decryptBackup(pendingEncrypted, decryptPass);
      if (importJSON(plain)) {
        setPendingEncrypted(null);
        setDecryptPass('');
        setDecryptError('');
        notify('Copia cifrada importada correctamente');
      } else {
        setDecryptError('El contenido descifrado no tiene un formato válido.');
      }
    } catch {
      setDecryptError('Contraseña incorrecta o archivo dañado.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Sistema"
        title="Ajustes"
        description="Preferencias, privacidad y control total sobre tus datos."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="overflow-hidden">
          <PanelHeader title="Perfil" subtitle="Cómo te llamamos en el resumen" />
          <div className="space-y-3 px-5 pb-5">
            <Field label="Nombre" htmlFor="settings-name">
              <Input
                id="settings-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => {
                  updateSettings({ displayName: name.trim() || 'Tú' });
                  notify('Nombre actualizado');
                }}
                placeholder="Tu nombre"
              />
            </Field>
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg-muted">
              <span className="flex items-center gap-1.5 font-medium text-fg">
                <Icon name="ShieldCheck" className="size-3.5 text-positive" />
                Sin cuentas, sin servidores
              </span>
              Vaulta guarda todo en el almacenamiento local de este navegador. No hay registro, ni
              sincronización, ni analítica.
            </div>
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader title="Apariencia" subtitle="Elige el tema de la interfaz" />
          <div className="grid gap-2 px-5 pb-5 sm:grid-cols-3">
            {THEMES.map((theme) => (
              <button
                key={theme.value}
                type="button"
                onClick={() => updateSettings({ theme: theme.value })}
                className={cn(
                  'flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors',
                  settings.theme === theme.value
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-surface-2 hover:border-line-strong',
                )}
              >
                <Icon
                  name={theme.icon}
                  className={cn('size-4', settings.theme === theme.value ? 'text-accent' : 'text-fg-subtle')}
                />
                <span className="text-[12.5px] font-medium text-fg">{theme.label}</span>
                <span className="text-[10.5px] leading-snug text-fg-subtle">{theme.description}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader title="Formato y moneda" subtitle="Cómo se muestran los importes" />
          <div className="space-y-3 px-5 pb-5">
            <Field label="Moneda" htmlFor="settings-currency">
              <Select
                id="settings-currency"
                value={settings.currency}
                onChange={(event) => {
                  const next = CURRENCIES.find((currency) => currency.code === event.target.value);
                  updateSettings({ currency: event.target.value, locale: next?.locale ?? 'es-ES' });
                }}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
              <p className="text-[11px] tracking-[0.03em] text-fg-subtle uppercase">Vista previa</p>
              <p className="mt-1 text-[15px] font-semibold text-fg tabular">
                {formatMoney(1234.56, { currency: settings.currency, locale: symbol, decimals: true, raw: true })}
              </p>
            </div>
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader title="Privacidad" subtitle="Importes a la vista solo cuando tú quieras" />          <div className="px-5 pb-5">
            <Toggle
              checked={settings.privacyMode}
              onChange={(next) => updateSettings({ privacyMode: next })}
              label="Modo privacidad"
              description="Sustituye todos los importes por puntos suspensivos. Útil en el transporte público o compartiendo pantalla."
            />
            <Divider className="my-3" />
            <Toggle
              checked={settings.theme === 'system'}
              onChange={(next) => updateSettings({ theme: next ? 'system' : 'dark' })}
              label="Seguir al sistema"
              description="Cambia automáticamente entre claro y oscuro."
            />
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Tus datos"
          subtitle={
            settings.lastBackupAt
              ? `Última copia: ${formatDate(settings.lastBackupAt.slice(0, 10), 'medium')}`
              : 'Todo está en este navegador. Haz copias cuando quieras.'
          }
        />
        {needsBackupReminder ? (
          <div className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft/50 px-3.5 py-2.5 text-[12px]">
            <span className="flex items-center gap-2 text-fg">
              <Icon name="AlertTriangle" className="size-4 shrink-0 text-warning" />
              {backupDays === null
                ? 'Aún no has descargado ninguna copia de seguridad.'
                : `Llevas ${backupDays} días sin exportar una copia de seguridad.`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={doExport}>
                Exportar JSON
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEncryptPass('');
                  setEncryptConfirm('');
                  setEncryptError('');
                  setEncryptOpen(true);
                }}
              >
                <Icon name="Lock" className="size-3.5" />
                Exportar cifrado
              </Button>
            </div>
          </div>
        ) : null}
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-5">
          <DataAction
            icon="Download"
            title="Exportar JSON"
            description="Descarga un respaldo en texto plano."
            onClick={doExport}
          />
          <DataAction
            icon="Lock"
            title="Exportar cifrado"
            description="Protege tu copia con contraseña (AES-GCM)."
            onClick={() => {
              setEncryptPass('');
              setEncryptConfirm('');
              setEncryptError('');
              setEncryptOpen(true);
            }}
          />
          <DataAction
            icon="Upload"
            title="Importar"
            description="Restaura copias JSON normales o cifradas."
            onClick={() => fileRef.current?.click()}
          />
          <DataAction
            icon="Undo2"
            title="Datos de ejemplo"
            description="Vuelve al conjunto de demostración con 11 meses."
            onClick={() => setConfirmReset(true)}
          />
          <DataAction
            icon="Trash2"
            title="Empezar de cero"
            description="Borra todo y deja la app vacía."
            danger
            onClick={() => setConfirmWipe(true)}
          />
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void doImport(file);
              event.target.value = '';
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-line px-5 py-3 sm:grid-cols-4">
          <Metric label="Cuentas" value={state.accounts.length} />
          <Metric label="Movimientos" value={state.transactions.length} />
          <Metric label="Categorías" value={state.categories.length} />
          <Metric label="Reglas" value={state.rules.length} />
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="overflow-hidden">
          <PanelHeader title="Atajos de teclado" subtitle="Para moverse más rápido" />
          <ul className="divide-y divide-line/60 px-5 pb-4 text-[12.5px]">
            {[
              { keys: ['N'], label: 'Nuevo movimiento' },
              { keys: ['P'], label: 'Activar / desactivar privacidad' },
              { keys: ['/'], label: 'Buscar movimientos' },
              { keys: ['Esc'], label: 'Cerrar diálogo' },
            ].map((shortcut) => (
              <li key={shortcut.label} className="flex items-center justify-between gap-3 py-2">
                <span className="text-fg-muted">{shortcut.label}</span>
                <span className="flex items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="overflow-hidden">
          <PanelHeader title="Acerca de Vaulta" subtitle="Versión 1.0 · local-first" />
          <div className="space-y-2 px-5 pb-5 text-[12.5px] leading-relaxed text-fg-muted">
            <p>
              Vaulta es un gestor de finanzas personales que funciona por completo en tu navegador:
              sin servidor, sin cuenta y sin telemetría.
            </p>
            <p>
              Los datos se guardan con <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px]">localStorage</code>.
              Si borras los datos del sitio, se pierden: exporta una copia de vez en cuando.
            </p>
            <p className="flex items-center gap-1.5 text-[11.5px] text-fg-subtle">
              <Icon name="ShieldCheck" className={cn('size-3.5', swReady && 'text-positive')} />
              {swReady
                ? 'Modo sin conexión activo (Service Worker listo).'
                : 'Modo sin conexión disponible al instalar desde producción (GitHub Pages / preview).'}
            </p>
            <p className="flex items-center gap-1.5 text-[11.5px] text-fg-subtle">
              <Icon name="Info" className="size-3.5" />
              Inspirado en la experiencia de Whisper Money.
            </p>
          </div>
        </Panel>
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Restaurar datos de ejemplo"
        description="Se sobrescribe todo lo que tengas ahora."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setConfirmReset(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                resetDemoData();
                setConfirmReset(false);
                notify('Datos de ejemplo restaurados');
              }}
            >
              Restaurar
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Volverás a tener 6 cuentas, 18 categorías y unos 11 meses de movimientos de ejemplo. Los
          datos actuales se perderán.
        </p>
      </Modal>

      <Modal
        open={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        title="Empezar de cero"
        description="Elimina todas tus cuentas, movimientos y objetivos."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setConfirmWipe(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              size="md"
              onClick={() => {
                wipeData();
                setConfirmWipe(false);
                notify('Todo listo para empezar de cero', 'info');
              }}
            >
              Borrar todo
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-fg-muted">
          Se conservan las categorías para que puedas empezar a registrar movimientos de inmediato.
          Esta acción no se puede deshacer.
        </p>
      </Modal>

      <Modal
        open={encryptOpen}
        onClose={() => setEncryptOpen(false)}
        title="Exportar copia cifrada"
        description="Cifra tus datos localmente con AES-256-GCM antes de descargar el archivo."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setEncryptOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={() => void doEncryptedExport()}>
              Descargar cifrado
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Contraseña" htmlFor="enc-pass">
            <Input
              id="enc-pass"
              type="password"
              value={encryptPass}
              onChange={(e) => setEncryptPass(e.target.value)}
              placeholder="Mínimo 4 caracteres"
              autoFocus
            />
          </Field>
          <Field label="Confirmar contraseña" htmlFor="enc-confirm">
            <Input
              id="enc-confirm"
              type="password"
              value={encryptConfirm}
              onChange={(e) => setEncryptConfirm(e.target.value)}
              placeholder="Repite la contraseña"
            />
          </Field>
          {encryptError ? (
            <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12px] text-negative">
              {encryptError}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={!!pendingEncrypted}
        onClose={() => setPendingEncrypted(null)}
        title="Importar copia cifrada"
        description="Introduce la contraseña con la que se protegió este archivo."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => setPendingEncrypted(null)}>
              Cancelar
            </Button>
            <Button variant="primary" size="md" onClick={() => void doDecryptImport()}>
              Descifrar e importar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Contraseña" htmlFor="dec-pass">
            <Input
              id="dec-pass"
              type="password"
              value={decryptPass}
              onChange={(e) => setDecryptPass(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void doDecryptImport();
              }}
              placeholder="Tu contraseña"
              autoFocus
            />
          </Field>
          {decryptError ? (
            <p className="rounded-lg border border-negative/25 bg-negative-soft px-3 py-2 text-[12px] text-negative">
              {decryptError}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

function DataAction({
  icon,
  title,
  description,
  onClick,
  danger,
}: {
  icon: string;
  title: string;
  description: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-start gap-1.5 rounded-xl border border-line bg-surface-2 p-3 text-left transition-colors hover:border-line-strong hover:bg-surface-hover',
        danger && 'hover:border-negative/40',
      )}
    >
      <span
        className={cn(
          'flex size-7 items-center justify-center rounded-lg border border-line bg-surface',
          danger ? 'text-negative' : 'text-fg-muted',
        )}
      >
        <Icon name={icon} className="size-3.5" />
      </span>
      <span className={cn('text-[12.5px] font-medium', danger ? 'text-negative' : 'text-fg')}>
        {title}
      </span>
      <span className="text-[10.5px] leading-snug text-fg-subtle">{description}</span>
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-[10px] tracking-[0.04em] text-fg-subtle uppercase">{label}</p>
      <p className="text-[14px] font-semibold text-fg tabular">{value}</p>
    </div>
  );
}
