import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NAV_GROUPS, NAV_ITEMS, findNavItem } from '@/lib/nav';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { initials } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { Kbd } from '@/components/ui/Primitives';
import { Logo } from './Logo';
import { TransactionDialog } from '@/components/transactions/TransactionDialog';

interface QuickAddContextValue {
  openTransactionDialog: () => void;
}

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

export function useQuickAdd() {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error('useQuickAdd must be used inside <AppShell>');
  return ctx;
}

function NavSection({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
      {NAV_GROUPS.map((group) => {
        const items = NAV_ITEMS.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group}>
            <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">
              {group}
            </p>
            <ul className="space-y-0.5">
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] font-medium transition-colors',
                        isActive
                          ? 'bg-accent-soft text-accent'
                          : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          name={item.icon}
                          className={cn('size-4 shrink-0', isActive ? 'text-accent' : 'text-fg-subtle group-hover:text-fg-muted')}
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function SidebarFooter() {
  const { state, togglePrivacy } = useStore();
  const navigate = useNavigate();
  const theme = state.settings.theme;

  return (
    <div className="border-t border-line px-2.5 pt-2.5 pb-3">
      <button
        type="button"
        onClick={() => navigate('/ajustes')}
        className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-surface-hover"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold text-fg-muted">
          {initials(state.settings.displayName || 'Vaulta')}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium text-fg">
            {state.settings.displayName || 'Tu cuenta'}
          </span>
          <span className="block truncate text-[11px] text-fg-subtle">Solo en este dispositivo</span>
        </span>
        <Icon name="ChevronRight" className="size-3.5 shrink-0 text-fg-subtle" />
      </button>
      <div className="mt-1.5 flex items-center gap-0.5">
        <button
          type="button"
          onClick={togglePrivacy}
          className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-[11.5px] font-medium text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg"
          title="Ocultar importes (P)"
        >
          <Icon name={state.settings.privacyMode ? 'EyeOff' : 'Eye'} className="size-3.5" />
          {state.settings.privacyMode ? 'Importes ocultos' : 'Ocultar importes'}
        </button>
        <button
          type="button"
          onClick={() =>
            navigate('/ajustes', { state: { focus: 'appearance' } })
          }
          className="flex size-7 items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg"
          title={`Tema: ${theme === 'system' ? 'sistema' : theme === 'dark' ? 'oscuro' : 'claro'}`}
        >
          <Icon name={theme === 'system' ? 'Monitor' : theme === 'dark' ? 'Moon' : 'Sun'} className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function AppShell() {
  const { state, togglePrivacy } = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [query, setQuery] = useState('');

  const current = findNavItem(location.pathname);

  const openTransactionDialog = useCallback(() => setDialogOpen(true), []);
  const quickAdd = useMemo(() => ({ openTransactionDialog }), [openTransactionDialog]);

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;
      if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        setDialogOpen(true);
      }
      if (event.key === 'p' || event.key === 'P') {
        event.preventDefault();
        togglePrivacy();
      }
      if (event.key === '/') {
        event.preventDefault();
        document.getElementById('global-search')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePrivacy]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    navigate(`/transacciones?q=${encodeURIComponent(value)}`);
    setQuery('');
  };

  return (
    <QuickAddContext.Provider value={quickAdd}>
      <div className="flex min-h-dvh">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-dvh w-[252px] shrink-0 flex-col border-r border-line bg-surface/50 backdrop-blur-sm lg:flex">
          <div className="flex h-14 items-center px-4">
            <NavLink to="/" className="flex items-center gap-2.5">
              <Logo size={26} />
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-fg">Vaulta</span>
              <span className="ml-0.5 rounded border border-line px-1 py-px text-[9px] font-medium tracking-wide text-fg-subtle uppercase">
                local
              </span>
            </NavLink>
          </div>
          <NavSection />
          <SidebarFooter />
        </aside>

        {/* Mobile drawer */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div
              className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="animate-pop absolute inset-y-0 left-0 flex w-[272px] flex-col border-r border-line bg-surface">
              <div className="flex h-14 items-center justify-between px-4">
                <NavLink to="/" className="flex items-center gap-2.5">
                  <Logo size={26} />
                  <span className="text-[15px] font-semibold tracking-[-0.02em] text-fg">Vaulta</span>
                </NavLink>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-hover hover:text-fg"
                  aria-label="Cerrar menú"
                >
                  <Icon name="X" className="size-4" />
                </button>
              </div>
              <NavSection onNavigate={() => setMobileOpen(false)} />
              <SidebarFooter />
            </aside>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-md">
            <div className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:px-8">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex size-9 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg lg:hidden"
                aria-label="Abrir menú"
              >
                <Icon name="Menu" className="size-4.5" />
              </button>

              <div className="hidden min-w-0 items-center gap-2 md:flex">
                <span className="truncate text-[13px] font-medium text-fg">{current.title}</span>
                <span className="text-fg-subtle">/</span>
                <span className="truncate text-[12.5px] text-fg-subtle">
                  {new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
                </span>
              </div>

              <div className="flex-1" />

              <form onSubmit={submitSearch} className="relative hidden sm:block">
                <Icon
                  name="Search"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle"
                />
                <input
                  id="global-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar…"
                  className="h-8 w-40 rounded-lg border border-line bg-surface-2 pr-8 pl-7.5 text-[12.5px] text-fg transition-all placeholder:text-fg-subtle hover:border-line-strong focus:w-52 focus:border-accent focus:bg-surface focus:outline-none lg:w-44"
                />
                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
                  <Kbd>/</Kbd>
                </span>
              </form>

              <button
                type="button"
                onClick={togglePrivacy}
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg transition-colors',
                  state.settings.privacyMode
                    ? 'bg-accent-soft text-accent'
                    : 'text-fg-subtle hover:bg-surface-hover hover:text-fg',
                )}
                title="Ocultar importes (P)"
                aria-label="Ocultar importes"
              >
                <Icon name={state.settings.privacyMode ? 'EyeOff' : 'Eye'} className="size-4" />
              </button>

              <button
                type="button"
                onClick={openTransactionDialog}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent pr-3 pl-2.5 text-[12.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
                title="Nuevo movimiento (N)"
              >
                <Icon name="Plus" className="size-3.5" strokeWidth={2.5} />
                <span className="hidden sm:inline">Añadir</span>
              </button>
            </div>
          </header>

          <main className="app-glow flex-1">
            <div key={location.pathname} className="animate-in-up mx-auto w-full max-w-[1360px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8 lg:py-8">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      <TransactionDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </QuickAddContext.Provider>
  );
}
