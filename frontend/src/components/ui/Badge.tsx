import type { HTMLAttributes, ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { JobStatus } from '../../types/api';

export type BadgeVariant =
  | 'default'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'verified'
  | 'neutral';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-brand-50 text-brand-800 border-brand-200/80',
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  info: 'bg-sky-50 text-sky-800 border-sky-200',
  verified: 'bg-trust-50 text-trust-800 border-trust-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const Badge = ({
  variant = 'default',
  icon,
  className = '',
  children,
  ...props
}: BadgeProps) => {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap',
        VARIANT_CLASSES[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {icon ? (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {icon}
        </span>
      ) : variant === 'verified' ? (
        <ShieldCheck className="h-3.5 w-3.5 text-trust-600 shrink-0" aria-hidden="true" />
      ) : null}
      {children}
    </span>
  );
};

const JOB_STATUS_CONFIG: Record<string, { label: string; variant: BadgeVariant }> = {
  open: { label: 'Open', variant: 'info' },
  in_progress: { label: 'In Progress', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
  closed: { label: 'Closed', variant: 'neutral' },
};

export const getJobStatusMeta = (
  status: JobStatus | string
): { label: string; variant: BadgeVariant } => {
  return JOB_STATUS_CONFIG[status] ?? { label: status, variant: 'neutral' };
};

export const JobStatusBadge = ({
  status,
  className = '',
}: {
  status: JobStatus | string;
  className?: string;
}) => {
  const { label, variant } = getJobStatusMeta(status);
  return (
    <Badge variant={variant} className={className}>
      {label}
    </Badge>
  );
};
