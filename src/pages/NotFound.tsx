import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-line bg-surface text-fg-subtle">
        <Icon name="CircleHelp" className="size-6" />
      </div>
      <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-fg">Esta página no existe</h1>
      <p className="mt-1 max-w-sm text-[13px] text-fg-muted">
        Puede que el enlace esté mal escrito o que la sección se haya movido.
      </p>
      <Link to="/" className="mt-5">
        <Button variant="primary" size="md">
          Volver al resumen
        </Button>
      </Link>
    </div>
  );
}
