import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, DollarSign, Send, ShieldCheck } from 'lucide-react';
import { quoteService } from '../services/api';
import type { Quote } from '../types/api';
import { extractApiError, getApiErrorStatus } from '../utils/apiError';
import { formatBudget } from '../utils/formatLocation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Textarea,
} from './ui';

export interface QuoteSubmitFormProps {
  jobId: string;
  jobTitle?: string;
  jobBudget?: number | string | null;
  onQuoteSubmitted: (quote: Quote) => void;
}

interface QuoteFieldErrors {
  amount?: string;
  description?: string;
}

const NUMERIC_PATTERN = /^-?\d+(\.\d+)?$/;
const VALID_CURRENCY_PATTERN = /^\d+(\.\d{1,2})?$/;
const MAX_QUOTE_AMOUNT = 1_000_000;

const QuoteSubmitForm = ({
  jobId,
  jobTitle,
  jobBudget,
  onQuoteSubmitted,
}: QuoteSubmitFormProps) => {
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<QuoteFieldErrors>({});
  const [submitError, setSubmitError] = useState<{
    variant: 'warning' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeJobIdRef = useRef(jobId);
  const submitRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      submitRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeJobIdRef.current = jobId;
    submitRequestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setSubmitError(null);
  }, [jobId]);

  const validateForm = (): { amount: number; description: string } | null => {
    const errors: QuoteFieldErrors = {};
    const trimmedAmount = amountInput.trim();
    const trimmedDescription = description.trim();

    let parsedAmount = Number.NaN;

    if (!trimmedAmount) {
      errors.amount = 'Please enter your quote amount in dollars.';
    } else if (!NUMERIC_PATTERN.test(trimmedAmount)) {
      errors.amount = 'Please enter a valid numeric dollar amount (for example, 185 or 185.50).';
    } else {
      parsedAmount = Number(trimmedAmount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        errors.amount = 'Quote amount must be greater than $0.';
      } else if (!VALID_CURRENCY_PATTERN.test(trimmedAmount)) {
        errors.amount = 'Please enter a positive dollar amount with up to 2 decimal places.';
      } else {
        const cents = Math.round(parsedAmount * 100);
        if (!Number.isSafeInteger(cents) || cents <= 0 || parsedAmount > MAX_QUOTE_AMOUNT) {
          errors.amount = 'Please enter a valid quote amount up to $1,000,000.';
        }
      }
    }

    if (!trimmedDescription) {
      errors.description = 'Please describe your scope of work, included items, and timeline.';
    }

    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
      return null;
    }

    return {
      amount: Math.round(parsedAmount * 100) / 100,
      description: trimmedDescription,
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || isSubmittingRef.current) {
      return;
    }

    setSubmitError(null);

    const validated = validateForm();
    if (!validated) {
      return;
    }

    const targetJobId = jobId;
    const requestId = ++submitRequestIdRef.current;
    const isStale = () =>
      !isMountedRef.current ||
      activeJobIdRef.current !== targetJobId ||
      submitRequestIdRef.current !== requestId;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await quoteService.submitQuote(targetJobId, {
        amount: validated.amount,
        description: validated.description,
      });
      if (isStale()) return;
      onQuoteSubmitted(response.data);
    } catch (err) {
      if (isStale()) return;
      const status = getApiErrorStatus(err);
      if (status === 409) {
        const backendMessage = extractApiError(err, '');
        const message = backendMessage.toLowerCase().includes('already')
          ? backendMessage
          : 'You already submitted a quote for this job.';
        setSubmitError({
          variant: 'warning',
          title: 'Quote Already Submitted',
          message,
        });
      } else if (status === 403) {
        setSubmitError({
          variant: 'error',
          title: 'Verification Required',
          message: extractApiError(
            err,
            'Only verified Pros can submit quotes on open jobs. Please verify your COI and business documents in your Profile.'
          ),
        });
      } else {
        setSubmitError({
          variant: 'error',
          title: 'Unable to Submit Quote',
          message: extractApiError(
            err,
            'We could not submit your quote right now. Please review your details and try again.'
          ),
        });
      }
    } finally {
      if (isStale()) return;
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const formattedBudget =
    jobBudget !== null && jobBudget !== undefined && jobBudget !== ''
      ? formatBudget(jobBudget)
      : null;

  return (
    <Card className="border-trust-200/80 shadow-card">
      <CardHeader className="border-b border-slate-100 bg-gradient-to-r from-trust-50/70 via-white to-brand-50/40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant="verified"
            icon={<ShieldCheck className="h-3.5 w-3.5 text-trust-600" />}
          >
            $0 Lead Fee — Bid Free
          </Badge>
          <span className="text-xs font-medium text-slate-600">
            Keep 100% of tips • Pay 6% ($3 min) only if hired
          </span>
        </div>

        <CardTitle className="mt-3 text-xl">Submit Your Quote</CardTitle>
        <CardDescription>
          {jobTitle
            ? `Send a clear, all-inclusive quote for "${jobTitle}" directly to the homeowner with zero lead fees.`
            : 'Send a clear, all-inclusive quote directly to the homeowner with zero lead fees.'}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        {submitError && (
          <Alert
            variant={submitError.variant}
            title={submitError.title}
            onDismiss={() => setSubmitError(null)}
          >
            {submitError.message}
          </Alert>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <Input
            id="quote-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            label="Quoted Price (USD)"
            placeholder="e.g., 185 or 185.50"
            required
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              if (fieldErrors.amount) {
                setFieldErrors((prev) => ({ ...prev, amount: undefined }));
              }
            }}
            error={fieldErrors.amount}
            hint={
              formattedBudget && formattedBudget !== 'TBD'
                ? `Homeowner estimated budget: ${formattedBudget}. Quote your fair, transparent total.`
                : 'Enter your total price in US dollars (up to 2 decimal places).'
            }
            disabled={isSubmitting}
          />

          <Textarea
            id="quote-description"
            name="description"
            label="Scope, Included Work & Timeline"
            placeholder="Outline what is included in your price, equipment or materials you bring, and your earliest availability..."
            rows={4}
            required
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({ ...prev, description: undefined }));
              }
            }}
            error={fieldErrors.description}
            hint="Clear scope and realistic scheduling help homeowners compare quotes with confidence."
            disabled={isSubmitting}
          />

          <div className="rounded-xl border border-trust-200/70 bg-trust-50/50 p-3.5 text-xs text-slate-700">
            <ul className="space-y-1.5">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-trust-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">$0 Lead Fee:</strong> Never pay
                  just to send a bid or talk to a Denton County homeowner.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <DollarSign className="h-3.5 w-3.5 shrink-0 text-trust-600" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900">Fair Settlement:</strong> 6%
                  platform fee ($3 minimum) applies only when the job is completed and approved —
                  100% of tips go directly to you.
                </span>
              </li>
            </ul>
          </div>

          <Button
            type="submit"
            variant="secondary"
            size="lg"
            fullWidth
            isLoading={isSubmitting}
            leftIcon={<Send className="h-4 w-4" />}
          >
            {isSubmitting ? 'Submitting Free Quote...' : 'Submit Free Quote ($0 Lead Fee)'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export default QuoteSubmitForm;
