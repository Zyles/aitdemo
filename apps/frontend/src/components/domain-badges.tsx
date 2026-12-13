import {
  formatMultiplier,
  formatPoints,
  type CampaignDto,
  type TierDto,
  type TransactionDto,
} from '@aitdemo/shared';
import { SparklesIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';

type TierVariant = 'silver' | 'gold' | 'muted';

/** Tier codes with their own domain colour token; any other tier gets the neutral badge. */
export function tierVariant(tierCode: string): TierVariant {
  switch (tierCode) {
    case 'SILVER':
      return 'silver';
    case 'GOLD':
      return 'gold';
    default:
      return 'muted';
  }
}

/** Tier name in the tier's colour (domain tokens `--color-tier-*`). */
export function TierBadge({ tierCode, tierName }: { tierCode: string; tierName: string }) {
  return (
    <Badge variant={tierVariant(tierCode)} data-tier={tierCode}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current opacity-70" />
      {tierName}
    </Badge>
  );
}

/** Where a campaign badge links to: the campaigns page (both roles), with that campaign marked. */
export function campaignHref(campaignId: string): string {
  return `/campaigns?campaign=${encodeURIComponent(campaignId)}`;
}

/** "Campaign C-001, Gold double points, March 2026, 2x" (the name is left out when unknown). */
export function campaignLabel(
  campaignId: string,
  campaignName: string | null,
  multiplierMilli: number,
): string {
  const parts = [`Campaign ${campaignId}`, campaignName, formatMultiplier(multiplierMilli)];
  return parts.filter((part) => part !== null && part !== '').join(', ');
}

/**
 * Marks a transaction where a campaign applied (domain token `--color-campaign`), short enough
 * to sit on one line next to the points: `C-001 · 2x` (SPEC 20.2). The full name is the link's
 * title and accessible name; the link opens the campaigns page with the campaign highlighted.
 */
export function CampaignBadge({
  campaignId,
  campaignName,
  multiplierMilli,
}: {
  campaignId: string;
  campaignName: string | null;
  multiplierMilli: number;
}) {
  const label = campaignLabel(campaignId, campaignName, multiplierMilli);
  return (
    <Badge
      asChild
      variant="campaign"
      // py-px: as tall as a line of table text, so a row with the badge is no taller than one
      // without it.
      className="py-px tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      <Link
        to={campaignHref(campaignId)}
        aria-label={label}
        title={label}
        data-campaign={campaignId}
      >
        <SparklesIcon aria-hidden="true" />
        {campaignId} · {formatMultiplier(multiplierMilli)}
      </Link>
    </Badge>
  );
}

/**
 * The points of a transaction with its campaign badge (if any) on the same line, badge first so
 * the numbers stay right-aligned. Never wraps: table rows keep one line height (SPEC 20.2).
 */
export function TransactionPoints({
  transaction,
}: {
  transaction: Pick<TransactionDto, 'points' | 'campaignId' | 'campaignName' | 'multiplierMilli'>;
}) {
  return (
    <span className="flex items-center justify-end gap-2 whitespace-nowrap">
      {transaction.campaignId === null ? null : (
        <CampaignBadge
          campaignId={transaction.campaignId}
          campaignName={transaction.campaignName}
          multiplierMilli={transaction.multiplierMilli}
        />
      )}
      <span className="font-semibold tabular-nums">{formatPoints(transaction.points)}</span>
    </span>
  );
}

/** The tiers a campaign applies to, as tier badges (names from `tiers` once loaded). */
export function CampaignTiers({
  campaign,
  tiers,
}: {
  campaign: Pick<CampaignDto, 'tierCodes'>;
  tiers: readonly TierDto[] | undefined;
}) {
  // SPEC 17: a campaign always names its tiers, so this is never empty (no "All tiers").
  return (
    <div className="flex flex-wrap gap-1">
      {campaign.tierCodes.map((code) => (
        <TierBadge
          key={code}
          tierCode={code}
          tierName={tiers?.find((tier) => tier.code === code)?.name ?? code}
        />
      ))}
    </div>
  );
}
