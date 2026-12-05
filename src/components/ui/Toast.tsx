import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

type ToastTone = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

const ToastContext = createContext<{ notify: (message: string, tone?: ToastTone) => void } | null>(
  null,
);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 3200);
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:right-6 sm:bottom-6 sm:left-auto sm:items-end">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'animate-pop pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] font-medium shadow-pop',
              toast.tone === 'success' && 'border-positive/25 bg-surface text-fg',
              toast.tone === 'error' && 'border-negative/30 bg-surface text-fg',
              toast.tone === 'info' && 'border-line bg-surface text-fg',
            )}
          >
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full',
                toast.tone === 'success' && 'bg-positive-soft text-positive',
                toast.tone === 'error' && 'bg-negative-soft text-negative',
                toast.tone === 'info' && 'bg-accent-soft text-accent',
              )}
            >
              <Icon
                name={toast.tone === 'success' ? 'Check' : toast.tone === 'error' ? 'AlertTriangle' : 'Info'}
                className="size-3.5"
              />
            </span>
            <span className="text-fg">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
