import {
  formatMilli,
  formatMultiplier,
  formatPoints,
  formatSek,
  pointsPreviewRequestSchema,
  validate,
  type PointsBreakdownDto,
  type PointsPreviewRequest,
} from '@aitdemo/shared';
import { skipToken, useQuery } from '@tanstack/react-query';
import { SparklesIcon } from 'lucide-react';
import { useMemo } from 'react';
import { errorMessage } from '@/api/client';
import { previewPoints } from '@/api/endpoints';
import { queryKeys } from '@/api/queries';
import { Badge } from '@/components/ui/badge';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';

export const PREVIEW_DEBOUNCE_MS = 300;

interface PointsPreviewProps {
  memberId: string;
  transactionDate: string;
  amount: string;
  debounceMs?: number;
}

/**
 * Live points preview for the register form. Once member, date and amount are valid it calls
 * `POST /points/preview` (debounced) and shows the rate, the campaign applied and the points.
 * The result region is `aria-live` so screen readers hear the new total.
 */
export function PointsPreview({
  memberId,
  transactionDate,
  amount,
  debounceMs = PREVIEW_DEBOUNCE_MS,
}: PointsPreviewProps) {
  const request = useMemo<PointsPreviewRequest | null>(() => {
    const parsed = validate(pointsPreviewRequestSchema, { memberId, transactionDate, amount });
    return parsed.ok ? parsed.value : null;
  }, [memberId, transactionDate, amount]);

  const debounced = useDebouncedValue(request, debounceMs);
  const settled = debounced === request;

  const preview = useQuery({
    queryKey: debounced === null ? queryKeys.pointsPreview : queryKeys.pointsPreviewFor(debounced),
    queryFn: debounced === null ? skipToken : ({ signal }) => previewPoints(debounced, signal),
    staleTime: 30_000,
    retry: false,
  });

  return (
    <section
      aria-labelledby="points-preview-title"
      className="flex h-full flex-col gap-3 rounded-lg border border-primary/40 bg-primary-subtle p-4"
    >
      <h3 id="points-preview-title" className="text-sm font-semibold">
        Points preview
      </h3>
      <div aria-live="polite" aria-atomic="true" data-testid="points-preview" className="grow">
        <PreviewBody
          hasRequest={request !== null}
          loading={!settled || preview.isFetching}
          error={preview.isError ? preview.error : null}
          data={request === null ? undefined : preview.data}
        />
      </div>
    </section>
  );
}

function PreviewBody({
  hasRequest,
  loading,
  error,
  data,
}: {
  hasRequest: boolean;
  loading: boolean;
  error: unknown;
  data: PointsBreakdownDto | undefined;
}) {
  if (!hasRequest) {
    return (
      <p className="text-sm text-muted-foreground">
        Choose a member, a date and an amount to see the points.
      </p>
    );
  }
  if (error !== null && !loading) {
    return (
      <p role="alert" className="text-sm text-danger">
        {errorMessage(error)}
      </p>
    );
  }
  if (data === undefined) {
    return <p className="text-sm text-muted-foreground">Calculating…</p>;
  }
  return (
    <dl className={cn('grid gap-2 text-sm transition-opacity', loading && 'opacity-60')}>
      <div className="flex items-baseline justify-between gap-2">
        <dt className="text-muted-foreground">Amount</dt>
        <dd className="font-medium tabular-nums">{formatSek(data.amountMinor)}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <dt className="text-muted-foreground">Rate</dt>
        <dd className="font-medium tabular-nums">{formatMilli(data.earnRateMilli)} pts/SEK</dd>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <dt className="text-muted-foreground">Campaign</dt>
        <dd>
          {data.campaignId === null ? (
            <span className="text-muted-foreground">None</span>
          ) : (
            <Badge variant="campaign" className="whitespace-normal">
              <SparklesIcon aria-hidden="true" />
              {data.campaignName ?? data.campaignId} · {formatMultiplier(data.multiplierMilli)}
            </Badge>
          )}
        </dd>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-primary/40 pt-3">
        <dt className="font-medium">Points</dt>
        <dd className="text-2xl font-semibold tabular-nums" data-testid="preview-points">
          {formatPoints(data.points)}
        </dd>
      </div>
    </dl>
  );
}
