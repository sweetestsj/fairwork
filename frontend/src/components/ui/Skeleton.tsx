import type { HTMLAttributes } from 'react';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  rounded?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
}

const ROUNDED_MAP: Record<NonNullable<SkeletonProps['rounded']>, string> = {
  sm: 'rounded',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-2xl',
  full: 'rounded-full',
};

export const Skeleton = ({ rounded = 'md', className = '', ...props }: SkeletonProps) => {
  return (
    <div
      aria-hidden="true"
      className={['animate-pulse bg-slate-200/80', ROUNDED_MAP[rounded], className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
};

export const SkeletonCard = ({ className = '' }: { className?: string }) => (
  <div
    aria-hidden="true"
    className={['rounded-2xl border border-slate-200 bg-white p-6 shadow-card space-y-3', className]
      .filter(Boolean)
      .join(' ')}
  >
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-4/5" />
    <div className="flex items-center gap-3 pt-2">
      <Skeleton rounded="full" className="h-6 w-20" />
      <Skeleton rounded="full" className="h-6 w-24" />
    </div>
  </div>
);
