import { formatSek, type TierDto, type TransactionDto } from '@aitdemo/shared';
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, LockIcon } from 'lucide-react';
import { useState } from 'react';
import { TierBadge, TransactionPoints } from '@/components/domain-badges';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '@/components/states';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { IMMUTABLE_TRANSACTIONS_NOTE } from '@/pages/transactions/immutability';
import {
  nextSort,
  sortTransactions,
  type SortKey,
  type SortState,
} from '@/pages/transactions/transaction-sort';

const COLUMNS = 6;

interface TransactionsTableProps {
  transactions: readonly TransactionDto[] | undefined;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  filtered: boolean;
  /** Tiers, for sorting "Member level" by tier sort order (not alphabetically). */
  tiers?: readonly TierDto[] | undefined;
  /** Replaces the admin's empty-state text (the member's own page has no register form). */
  emptyMessage?: { title: string; description: string };
}

interface Column {
  key: SortKey;
  label: string;
  numeric?: boolean;
}

const SORTABLE_COLUMNS: readonly Column[] = [
  { key: 'id', label: 'Transaction ID' },
  { key: 'transactionDate', label: 'Date' },
  { key: 'memberId', label: 'Member ID' },
  { key: 'tier', label: 'Member level' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'points', label: 'Points', numeric: true },
];

/** `aria-sort` of a column. The default order counts as Date, descending. */
function ariaSort(sort: SortState, key: SortKey): 'ascending' | 'descending' | 'none' {
  if (sort === null) return key === 'transactionDate' ? 'descending' : 'none';
  return sort.key === key ? sort.direction : 'none';
}

function SortIcon({ direction }: { direction: 'ascending' | 'descending' | 'none' }) {
  if (direction === 'ascending') return <ArrowUpIcon aria-hidden="true" className="size-3.5" />;
  if (direction === 'descending') return <ArrowDownIcon aria-hidden="true" className="size-3.5" />;
  return <ArrowUpDownIcon aria-hidden="true" className="size-3.5 opacity-50" />;
}

/** The lock next to "Transaction ID": transactions are immutable (SPEC 15). */
function ImmutableLock() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={IMMUTABLE_TRANSACTIONS_NOTE}
            data-testid="immutable-lock"
            className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
          >
            <LockIcon aria-hidden="true" className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{IMMUTABLE_TRANSACTIONS_NOTE}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * Transaction ID, Date, Member ID, Member level, Amount, Points (+ campaign badge linking to the
 * campaign). Every row is one line high (cells never wrap). Every header
 * is a sort button (asc, desc, back to the default: date newest first, then newest registered).
 * Read-only: transactions are never edited or deleted, so there are no row actions.
 */
export function TransactionsTable({
  transactions,
  isPending,
  error,
  onRetry,
  filtered,
  tiers,
  emptyMessage,
}: TransactionsTableProps) {
  const [sort, setSort] = useState<SortState>(null);
  const rows = transactions === undefined ? undefined : sortTransactions(transactions, sort, tiers);
  return (
    <Table aria-busy={isPending}>
      <TableCaption className="sr-only">
        Registered transactions. Sorted newest first unless you sort by a column. Points are
        calculated from the tier rate and any campaign that applied on the transaction date.
      </TableCaption>
      <TableHeader>
        <TableRow>
          {SORTABLE_COLUMNS.map((column) => {
            const direction = ariaSort(sort, column.key);
            return (
              <TableHead
                key={column.key}
                scope="col"
                aria-sort={direction}
                className={cn(column.numeric === true && 'text-right')}
              >
                <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    data-sort-key={column.key}
                    onClick={() => {
                      setSort((current) => nextSort(current, column.key));
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm py-0.5 font-medium hover:text-foreground',
                      direction !== 'none' && 'text-foreground',
                    )}
                  >
                    {column.label}
                    <SortIcon direction={direction} />
                  </button>
                  {column.key === 'id' ? <ImmutableLock /> : null}
                </span>
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRowsFor
          transactions={rows}
          isPending={isPending}
          error={error}
          onRetry={onRetry}
          filtered={filtered}
          {...(emptyMessage === undefined ? {} : { emptyMessage })}
        />
      </TableBody>
    </Table>
  );
}

function TableRowsFor({
  transactions,
  isPending,
  error,
  onRetry,
  filtered,
  emptyMessage,
}: TransactionsTableProps) {
  if (isPending) {
    return <TableSkeletonRows columns={COLUMNS} />;
  }
  if (error !== null || transactions === undefined) {
    return (
      <TableMessageRow columns={COLUMNS}>
        <ErrorState title="Could not load transactions" error={error} onRetry={onRetry} />
      </TableMessageRow>
    );
  }
  if (transactions.length === 0 && emptyMessage !== undefined) {
    return (
      <TableMessageRow columns={COLUMNS}>
        <EmptyState title={emptyMessage.title} description={emptyMessage.description} />
      </TableMessageRow>
    );
  }
  if (transactions.length === 0) {
    return (
      <TableMessageRow columns={COLUMNS}>
        <EmptyState
          title={filtered ? 'No transactions for this member' : 'No transactions yet'}
          description={
            filtered
              ? 'Pick another member or show all members.'
              : 'Register the first transaction with the form above.'
          }
        />
      </TableMessageRow>
    );
  }
  return (
    <>
      {transactions.map((transaction) => (
        <TableRow key={transaction.id} data-testid={`transaction-row-${transaction.id}`}>
          <TableCell className="max-w-56 font-mono text-xs font-medium">
            {/* The shop's own ID can be up to 64 characters: one line, cut off, full text on hover. */}
            <span className="block truncate" title={transaction.id}>
              {transaction.id}
            </span>
          </TableCell>
          <TableCell className="tabular-nums">{transaction.transactionDate}</TableCell>
          <TableCell className="min-w-40">
            <span className="font-mono text-xs">{transaction.memberId}</span>
            <span className="ml-2 text-muted-foreground">{transaction.memberName}</span>
          </TableCell>
          <TableCell>
            <TierBadge tierCode={transaction.tierCode} tierName={transaction.tierName} />
          </TableCell>
          <TableCell className="text-right tabular-nums">
            {formatSek(transaction.amountMinor)}
          </TableCell>
          <TableCell className="text-right">
            {/* The short campaign badge (C-001 · 2x) on the same line: rows stay one line high. */}
            <TransactionPoints transaction={transaction} />
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}
