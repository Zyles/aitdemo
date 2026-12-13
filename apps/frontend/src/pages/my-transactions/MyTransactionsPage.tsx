import { formatPoints } from '@aitdemo/shared';
import { useQuery } from '@tanstack/react-query';
import { tiersQuery, transactionsQuery } from '@/api/queries';
import { useSignedInUser } from '@/auth/auth-context';
import { PageHeader } from '@/components/states';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TransactionsTable } from '@/pages/transactions/TransactionsTable';

/**
 * A member user's own transactions (SPEC 12), read-only: the same sortable table as the admin
 * page, without the register form or the member filter, plus the total of the points shown.
 * The backend scopes the list to the session's member whatever the query says.
 */
export function MyTransactionsPage() {
  const user = useSignedInUser();
  const query = user.memberId === null ? {} : { memberId: user.memberId };
  const transactions = useQuery(transactionsQuery(query));
  const tiers = useQuery(tiersQuery);
  const total = (transactions.data ?? []).reduce((sum, transaction) => sum + transaction.points, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader description="Your purchases and the points each one earned." />
      <Card className="max-w-xs gap-2 py-4">
        <CardHeader className="px-4">
          <CardDescription id="total-points-label">Total points</CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          {transactions.isPending ? (
            <Skeleton className="h-8 w-24" />
          ) : (
            <p
              aria-labelledby="total-points-label"
              data-testid="total-points"
              className="text-3xl font-semibold tabular-nums"
            >
              {formatPoints(total)}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>My transactions</h2>
          </CardTitle>
          <CardDescription>Newest first. Click a column header to sort.</CardDescription>
        </CardHeader>
        <CardContent>
          <TransactionsTable
            transactions={transactions.data}
            isPending={transactions.isPending}
            error={transactions.error}
            onRetry={() => {
              void transactions.refetch();
            }}
            filtered={false}
            tiers={tiers.data}
            emptyMessage={{
              title: 'No transactions yet',
              description: 'Your purchases and their points show up here.',
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
