import { useQuery } from '@tanstack/react-query';
import { LockIcon } from 'lucide-react';
import { useState } from 'react';
import { membersQuery, tiersQuery, transactionsQuery } from '@/api/queries';
import { MemberCombobox } from '@/components/member-combobox';
import { PageHeader } from '@/components/states';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { IMMUTABLE_TRANSACTIONS_NOTE } from '@/pages/transactions/immutability';
import { TransactionForm } from '@/pages/transactions/TransactionForm';
import { TransactionsTable } from '@/pages/transactions/TransactionsTable';

/** The filter value for "All members" (no member chosen). */
const ALL_MEMBERS = '';

export function TransactionsPage({ previewDebounceMs }: { previewDebounceMs?: number }) {
  const [memberFilter, setMemberFilter] = useState(ALL_MEMBERS);
  const members = useQuery(membersQuery);
  const tiers = useQuery(tiersQuery);
  const query = memberFilter === ALL_MEMBERS ? {} : { memberId: memberFilter };
  const transactions = useQuery(transactionsQuery(query));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader description="Register purchases and see the points each one earns." />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Register a transaction</h2>
          </CardTitle>
          <CardDescription>
            The date decides whether a campaign applies. Amounts are in SEK.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TransactionForm {...(previewDebounceMs === undefined ? {} : { previewDebounceMs })} />
          <p
            data-testid="immutability-note"
            className="mt-6 flex items-start gap-2 border-t pt-4 text-sm text-muted-foreground"
          >
            <LockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {IMMUTABLE_TRANSACTIONS_NOTE}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>All transactions</h2>
          </CardTitle>
          <CardDescription>Newest first. Click a column header to sort.</CardDescription>
          <CardAction className="flex items-center gap-2">
            <Label htmlFor="transaction-member-filter" className="text-muted-foreground">
              Filter by member
            </Label>
            <MemberCombobox
              label="Filter by member"
              id="transaction-member-filter"
              className="h-8 w-64"
              members={members.data ?? []}
              value={memberFilter}
              onChange={setMemberFilter}
              clearOption="All members"
              placeholder="All members"
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          <TransactionsTable
            transactions={transactions.data}
            isPending={transactions.isPending}
            error={transactions.error}
            onRetry={() => {
              void transactions.refetch();
            }}
            filtered={memberFilter !== ALL_MEMBERS}
            tiers={tiers.data}
          />
        </CardContent>
      </Card>
    </div>
  );
}
