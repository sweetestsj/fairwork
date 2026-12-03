import type { HTMLAttributes } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean;
}

export const Card = ({ hoverable = false, className = '', children, ...props }: CardProps) => {
  return (
    <div
      className={[
        'rounded-2xl border border-slate-200/90 bg-white shadow-card',
        hoverable ? 'transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-card-hover' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </div>
  );
};

export const CardHeader = ({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) => {
  return (
    <div className={['px-6 pt-6 pb-3', className].filter(Boolean).join(' ')} {...props}>
      {children}
    </div>
  );
};

export const CardTitle = ({ className = '', children, ...props }: HTMLAttributes<HTMLHeadingElement>) => {
  return (
    <h3
      className={['font-display text-lg font-semibold text-slate-900 tracking-tight', className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </h3>
  );
};

export const CardDescription = ({
  className = '',
  children,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) => {
  return (
    <p className={['mt-1 text-sm text-slate-600 leading-relaxed', className].filter(Boolean).join(' ')} {...props}>
      {children}
    </p>
  );
};

export const CardContent = ({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) => {
  return (
    <div className={['px-6 py-4', className].filter(Boolean).join(' ')} {...props}>
      {children}
    </div>
  );
};

export const CardFooter = ({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) => {
  return (
    <div
      className={['px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3', className]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </div>
  );
};
