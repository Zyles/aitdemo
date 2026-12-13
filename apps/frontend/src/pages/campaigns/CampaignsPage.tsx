import { formatMultiplier } from '@aitdemo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/api/client';
import { deleteCampaign, updateCampaign } from '@/api/endpoints';
import { campaignsQuery, invalidateConfigDependants, queryKeys, tiersQuery } from '@/api/queries';
import { ConfirmDeleteDialog } from '@/components/ConfirmDeleteDialog';
import { CampaignTiers } from '@/components/domain-badges';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableMessageRow,
  TableSkeletonRows,
} from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CampaignDialog } from '@/pages/campaigns/CampaignDialog';
import {
  campaignRowId,
  HIGHLIGHTED_ROW_CLASS,
  useHighlightedCampaign,
} from '@/pages/campaigns/use-highlighted-campaign';

const COLUMNS = 7;

export function CampaignsPage() {
  const queryClient = useQueryClient();
  const campaigns = useQuery(campaignsQuery);
  const tiers = useQuery(tiersQuery);
  const highlighted = useHighlightedCampaign(campaigns.isSuccess);

  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => updateCampaign(id, { active }),
    onSuccess: async (saved) => {
      toast.success(`Campaign ${saved.id} ${saved.active ? 'activated' : 'deactivated'}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.campaigns }),
        invalidateConfigDependants(queryClient),
      ]);
    },
    onError: (error) => {
      toast.error(errorMessage(error));
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        description="Multiply points for some tiers between two dates (both inclusive). The highest multiplier wins; campaigns never stack."
        action={
          <CampaignDialog
            trigger={
              <Button>
                <PlusIcon aria-hidden="true" />
                New campaign
              </Button>
            }
          />
        }
      />
      <Card className="py-2">
        <CardContent className="px-2">
          <Table aria-busy={campaigns.isPending}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Campaign ID</TableHead>
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col">Dates</TableHead>
                <TableHead scope="col">Multiplier</TableHead>
                <TableHead scope="col">Tiers</TableHead>
                <TableHead scope="col">Active</TableHead>
                <TableHead scope="col" className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.isPending ? (
                <TableSkeletonRows columns={COLUMNS} />
              ) : campaigns.isError ? (
                <TableMessageRow columns={COLUMNS}>
                  <ErrorState
                    title="Could not load campaigns"
                    error={campaigns.error}
                    onRetry={() => {
                      void campaigns.refetch();
                    }}
                  />
                </TableMessageRow>
              ) : campaigns.data.length === 0 ? (
                <TableMessageRow columns={COLUMNS}>
                  <EmptyState title="No campaigns yet" description="Create the first campaign." />
                </TableMessageRow>
              ) : (
                campaigns.data.map((campaign) => (
                  <TableRow
                    key={campaign.id}
                    id={campaignRowId(campaign.id)}
                    data-testid={`campaign-row-${campaign.id}`}
                    data-highlighted={campaign.id === highlighted}
                    aria-current={campaign.id === highlighted ? 'true' : undefined}
                    className={HIGHLIGHTED_ROW_CLASS}
                  >
                    <TableCell className="font-mono text-xs font-medium">{campaign.id}</TableCell>
                    <TableCell>{campaign.name}</TableCell>
                    <TableCell className="tabular-nums">
                      {campaign.startDate} – {campaign.endDate}
                    </TableCell>
                    <TableCell>
                      <Badge variant="campaign">{formatMultiplier(campaign.multiplierMilli)}</Badge>
                    </TableCell>
                    <TableCell>
                      <CampaignTiers campaign={campaign} tiers={tiers.data} />
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={campaign.active}
                        disabled={toggle.isPending}
                        aria-label={`Active: ${campaign.name}`}
                        onCheckedChange={(active) => {
                          toggle.mutate({ id: campaign.id, active });
                        }}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <CampaignDialog
                          campaign={campaign}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit campaign ${campaign.id}`}
                              title={`Edit campaign ${campaign.id}`}
                            >
                              <PencilIcon />
                            </Button>
                          }
                        />
                        <ConfirmDeleteDialog
                          triggerLabel={`Delete campaign ${campaign.id}`}
                          title={`Delete campaign ${campaign.id}?`}
                          description={`${campaign.name} will be removed. Campaigns used by transactions cannot be deleted; deactivate them instead.`}
                          onConfirm={() => deleteCampaign(campaign.id)}
                          onDeleted={() => {
                            toast.success(`Campaign ${campaign.id} deleted`);
                            void queryClient.invalidateQueries({ queryKey: queryKeys.campaigns });
                            void invalidateConfigDependants(queryClient);
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
