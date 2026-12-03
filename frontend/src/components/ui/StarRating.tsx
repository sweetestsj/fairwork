import { useState } from 'react';
import { Star } from 'lucide-react';

export interface StarRatingProps {
  value: number;
  max?: number;
  size?: 'sm' | 'md' | 'lg';
  showValue?: boolean;
  count?: number;
  interactive?: boolean;
  onChange?: (rating: number) => void;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<StarRatingProps['size']>, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-5 w-5',
};

export const StarRating = ({
  value,
  max = 5,
  size = 'md',
  showValue = false,
  count,
  interactive = false,
  onChange,
  className = '',
}: StarRatingProps) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const clampedValue = Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0;
  const displayValue = hovered ?? clampedValue;

  return (
    <div
      className={['inline-flex items-center gap-1', className].filter(Boolean).join(' ')}
      role={interactive ? 'radiogroup' : 'img'}
      aria-label={interactive ? 'Select rating' : `Rated ${clampedValue.toFixed(1)} out of ${max} stars`}
    >
      <div className="inline-flex items-center gap-0.5">
        {Array.from({ length: max }, (_, idx) => {
          const starNumber = idx + 1;
          const isFilled = starNumber <= Math.round(displayValue);

          if (interactive) {
            return (
              <button
                key={starNumber}
                type="button"
                role="radio"
                aria-checked={Math.round(clampedValue) === starNumber}
                aria-label={`${starNumber} star${starNumber === 1 ? '' : 's'}`}
                onClick={() => onChange?.(starNumber)}
                onMouseEnter={() => setHovered(starNumber)}
                onMouseLeave={() => setHovered(null)}
                className="rounded p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <Star
                  className={[
                    SIZE_CLASSES[size],
                    isFilled ? 'fill-warm-400 text-warm-500' : 'fill-transparent text-slate-300',
                  ].join(' ')}
                />
              </button>
            );
          }

          return (
            <Star
              key={starNumber}
              aria-hidden="true"
              className={[
                SIZE_CLASSES[size],
                isFilled ? 'fill-warm-400 text-warm-500' : 'fill-transparent text-slate-300',
              ].join(' ')}
            />
          );
        })}
      </div>

      {showValue && (
        <span className="ml-1 text-sm font-semibold text-slate-800">
          {clampedValue > 0 ? clampedValue.toFixed(1) : 'New'}
        </span>
      )}
      {count !== undefined && (
        <span className="text-xs text-slate-500">({count})</span>
      )}
    </div>
  );
};
