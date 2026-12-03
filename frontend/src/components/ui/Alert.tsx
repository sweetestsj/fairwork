import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES: Record<
  AlertVariant,
  { container: string; iconColor: string; Icon: typeof Info; role: 'alert' | 'status' }
> = {
  info: {
    container: 'bg-sky-50/90 border-sky-200 text-sky-900',
    iconColor: 'text-sky-600',
    Icon: Info,
    role: 'status',
  },
  success: {
    container: 'bg-emerald-50/90 border-emerald-200 text-emerald-900',
    iconColor: 'text-emerald-600',
    Icon: CheckCircle2,
    role: 'status',
  },
  warning: {
    container: 'bg-amber-50/90 border-amber-200 text-amber-900',
    iconColor: 'text-amber-600',
    Icon: AlertTriangle,
    role: 'alert',
  },
  error: {
    container: 'bg-red-50/90 border-red-200 text-red-900',
    iconColor: 'text-red-600',
    Icon: AlertCircle,
    role: 'alert',
  },
};

export const Alert = ({
  variant = 'info',
  title,
  children,
  onDismiss,
  className = '',
}: AlertProps) => {
  const { container, iconColor, Icon, role } = VARIANT_STYLES[variant];

  return (
    <div
      role={role}
      aria-live={role === 'alert' ? 'assertive' : 'polite'}
      className={[
        'flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm',
        container,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon className={['mt-0.5 h-5 w-5 shrink-0', iconColor].join(' ')} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold leading-5">{title}</p>}
        <div className={title ? 'mt-1 leading-relaxed opacity-95' : 'leading-relaxed'}>
          {children}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="rounded-md p-1 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
