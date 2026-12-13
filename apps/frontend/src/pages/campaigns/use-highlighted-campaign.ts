import { useEffect } from 'react';
import { useSearchParams } from 'react-router';

/** DOM id of a campaign's table row, the target of a campaign badge link. */
export function campaignRowId(campaignId: string): string {
  return `campaign-${campaignId}`;
}

/**
 * The campaign a badge linked to (`/campaigns?campaign=C-001`, SPEC 20.2), or null. Once the
 * rows are rendered (`ready`), the row is scrolled into view.
 */
export function useHighlightedCampaign(ready: boolean): string | null {
  const [searchParams] = useSearchParams();
  const campaignId = searchParams.get('campaign');

  useEffect(() => {
    if (!ready || campaignId === null) return;
    document
      .getElementById(campaignRowId(campaignId))
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [ready, campaignId]);

  return campaignId;
}

/** Row classes for the highlighted campaign: the campaign domain tint. */
export const HIGHLIGHTED_ROW_CLASS =
  'data-[highlighted=true]:bg-campaign-subtle data-[highlighted=true]:hover:bg-campaign-subtle';
