import { formatMultiplier, type CampaignDto } from '@aitdemo/shared';
import { useQuery } from '@tanstack/react-query';
import { campaignsQuery, memberQuery, tiersQuery } from '@/api/queries';
import { useSignedInUser } from '@/auth/auth-context';
import { CampaignTiers } from '@/components/domain-badges';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableMessageRow,
  TableSkeletonRows,
} from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  campaignRowId,
  HIGHLIGHTED_ROW_CLASS,
  useHighlightedCampaign,
} from '@/pages/campaigns/use-highlighted-campaign';

const COLUMNS = 4;

/** Active campaigns that list `tierCode` (all active ones while the tier is unknown). */
export function campaignsForTier(
  campaigns: readonly CampaignDto[],
  tierCode: string | undefined,
): CampaignDto[] {
  return campaigns.filter(
    (campaign) =>
      campaign.active && (tierCode === undefined || campaign.tierCodes.includes(tierCode)),
  );
}

/**
 * Campaigns for a member user (SPEC 12), read-only: the active campaigns that apply to their
 * tier, with dates, multiplier and tiers. No create, edit, toggle or delete.
 */
export function MemberCampaignsPage() {
  const user = useSignedInUser();
  const campaigns = useQuery(campaignsQuery);
  const tiers = useQuery(tiersQuery);
  const member = useQuery({
    ...memberQuery(user.memberId ?? ''),
    enabled: user.memberId !== null,
  });
  const tierCode = member.data?.tierCode;
  const isPending = campaigns.isPending || (user.memberId !== null && member.isPending);
  const error = campaigns.error ?? member.error;
  const rows = campaignsForTier(campaigns.data ?? [], tierCode);
  const highlighted = useHighlightedCampaign(!isPending && error === null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        description={
          member.data === undefined
            ? 'Active campaigns. Purchases on these dates earn extra points.'
            : `Active campaigns for your tier (${member.data.tierName}). Purchases on these dates earn extra points.`
        }
      />
      <Card className="py-2">
        <CardContent className="px-2">
          <Table aria-busy={isPending}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col">Dates</TableHead>
                <TableHead scope="col">Multiplier</TableHead>
                <TableHead scope="col">Tiers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending ? (
                <TableSkeletonRows columns={COLUMNS} rows={2} />
              ) : error === null ? (
                rows.length === 0 ? (
                  <TableMessageRow columns={COLUMNS}>
                    <EmptyState
                      title="No active campaigns for your tier"
                      description="New campaigns show up here when they start."
                    />
                  </TableMessageRow>
                ) : (
                  rows.map((campaign) => (
                    <TableRow
                      key={campaign.id}
                      id={campaignRowId(campaign.id)}
                      data-testid={`campaign-row-${campaign.id}`}
                      data-highlighted={campaign.id === highlighted}
                      aria-current={campaign.id === highlighted ? 'true' : undefined}
                      className={HIGHLIGHTED_ROW_CLASS}
                    >
                      <TableCell>{campaign.name}</TableCell>
                      <TableCell className="tabular-nums">
                        {campaign.startDate} – {campaign.endDate}
                      </TableCell>
                      <TableCell>
                        <Badge variant="campaign">
                          {formatMultiplier(campaign.multiplierMilli)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <CampaignTiers campaign={campaign} tiers={tiers.data} />
                      </TableCell>
                    </TableRow>
                  ))
                )
              ) : (
                <TableMessageRow columns={COLUMNS}>
                  <ErrorState
                    title="Could not load campaigns"
                    error={error}
                    onRetry={() => {
                      void campaigns.refetch();
                      void member.refetch();
                    }}
                  />
                </TableMessageRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
