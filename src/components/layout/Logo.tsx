import { cn } from '@/lib/utils';

export function Logo({ className, size = 30 }: { className?: string; size?: number }) {
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id="vaulta-mark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8b7cff" />
            <stop offset="55%" stopColor="#6a58f5" />
            <stop offset="100%" stopColor="#4a3ce0" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="32" height="32" rx="9" fill="url(#vaulta-mark)" />
        <path
          d="M9.5 11.2c0-.7.8-1.1 1.4-.7l5.1 3.6 5.1-3.6c.6-.4 1.4 0 1.4.7v3.1c0 .3-.2.6-.4.8L16.6 19v4.4c0 .6-.5 1-1.1 1h-1.3c-.6 0-1-.4-1-1V19l-5.5-3.9a1 1 0 0 1-.4-.8v-3.1Z"
          fill="rgba(255,255,255,0.94)"
        />
        <circle cx="16" cy="14.4" r="1.1" fill="url(#vaulta-mark)" />
      </svg>
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <Logo size={28} />
      <span className="text-[15px] font-semibold tracking-[-0.02em] text-fg">Vaulta</span>
    </span>
  );
}
