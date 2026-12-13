import { formatMilli } from '@aitdemo/shared';
import { useQuery } from '@tanstack/react-query';
import { tiersQuery } from '@/api/queries';
import { TierBadge } from '@/components/domain-badges';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableMessageRow,
  TableSkeletonRows,
} from '@/components/states';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { NewTierDialog, TierDialog } from '@/pages/tiers/TierDialog';

/**
 * Tiers and their earn rates. ADMIN creates (SPEC 20.4) and edits them; a member user sees the
 * same table read-only as "Rates" (SPEC 12), without the New tier button and the edit column.
 */
export function TiersPage({ readOnly = false }: { readOnly?: boolean }) {
  const tiers = useQuery(tiersQuery);
  const columns = readOnly ? 3 : 4;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        description={
          readOnly
            ? 'Points you earn per SEK on each tier. Campaigns can multiply them.'
            : 'Each tier earns points per SEK. Rate changes apply to new transactions only.'
        }
        action={readOnly ? null : <NewTierDialog />}
      />
      <Card className="py-2">
        <CardContent className="px-2">
          <Table aria-busy={tiers.isPending}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Code</TableHead>
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col">Earn rate</TableHead>
                {readOnly ? null : (
                  <TableHead scope="col" className="text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.isPending ? (
                <TableSkeletonRows columns={columns} rows={2} />
              ) : tiers.isError ? (
                <TableMessageRow columns={columns}>
                  <ErrorState
                    title="Could not load tiers"
                    error={tiers.error}
                    onRetry={() => {
                      void tiers.refetch();
                    }}
                  />
                </TableMessageRow>
              ) : tiers.data.length === 0 ? (
                <TableMessageRow columns={columns}>
                  <EmptyState
                    title="No tiers"
                    description={
                      readOnly
                        ? 'No tiers have been set up yet.'
                        : 'Create the first tier with New tier, or run the seed command.'
                    }
                  />
                </TableMessageRow>
              ) : (
                tiers.data.map((tier) => (
                  <TableRow key={tier.code}>
                    <TableCell className="font-mono text-xs font-medium">{tier.code}</TableCell>
                    <TableCell>
                      <TierBadge tierCode={tier.code} tierName={tier.name} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatMilli(tier.earnRateMilli)} pts/SEK
                    </TableCell>
                    {readOnly ? null : (
                      <TableCell className="text-right">
                        <TierDialog tier={tier} />
                      </TableCell>
                    )}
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
