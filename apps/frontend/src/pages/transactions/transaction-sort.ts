import type { TierDto, TransactionDto } from '@aitdemo/shared';

/**
 * Client-side sorting of the loaded transactions (SPEC 13 item 3). Click a header: ascending,
 * again: descending, a third time: back to the default order (date newest first, then newest
 * registered first). Sorting is stable: rows that tie keep their default order.
 */
export const SORT_KEYS = ['id', 'transactionDate', 'memberId', 'tier', 'amount', 'points'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDirection = 'ascending' | 'descending';

/** null is the default order. */
export type SortState = { key: SortKey; direction: SortDirection } | null;

/** The three-click cycle for `key`. */
export function nextSort(current: SortState, key: SortKey): SortState {
  if (current?.key !== key) return { key, direction: 'ascending' };
  return current.direction === 'ascending' ? { key, direction: 'descending' } : null;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Numeric-aware: `TX-999` < `TX-1000`, `M-2` < `M-10`, `POS-9` < `POS-10`. */
export function compareIds(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * The default order: transaction date newest first, then newest registered first (`createdAt`).
 * A transaction ID is the shop's own text, so it says nothing about registration order. Rows
 * with the same date and `createdAt` keep the order the API sent them in (newest registered
 * first), because the sort is stable.
 */
export function compareDefault(a: TransactionDto, b: TransactionDto): number {
  if (a.transactionDate !== b.transactionDate) {
    return a.transactionDate < b.transactionDate ? 1 : -1;
  }
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? 1 : -1;
  }
  return 0;
}

type Comparator = (a: TransactionDto, b: TransactionDto) => number;

function tierComparator(tiers: readonly TierDto[] | undefined): Comparator {
  const order = new Map((tiers ?? []).map((tier) => [tier.code, tier.sortOrder]));
  // Unknown tiers (or tiers still loading) go last, by name, so the order is still deterministic.
  const rank = (code: string) => order.get(code) ?? Number.POSITIVE_INFINITY;
  return (a, b) => {
    const difference = rank(a.tierCode) - rank(b.tierCode);
    if (Number.isNaN(difference) || difference === 0) {
      return collator.compare(a.tierName, b.tierName);
    }
    return difference;
  };
}

function comparatorFor(key: SortKey, tiers: readonly TierDto[] | undefined): Comparator {
  const comparators: Record<SortKey, () => Comparator> = {
    id: () => (a, b) => compareIds(a.id, b.id),
    transactionDate: () => (a, b) => a.transactionDate.localeCompare(b.transactionDate),
    memberId: () => (a, b) => compareIds(a.memberId, b.memberId),
    tier: () => tierComparator(tiers),
    amount: () => (a, b) => a.amountMinor - b.amountMinor,
    points: () => (a, b) => a.points - b.points,
  };
  return comparators[key]();
}

/**
 * Sorts a copy of `rows`. Ties keep the default order (toSorted is stable and starts from the
 * default-ordered list), also when descending.
 */
export function sortTransactions(
  rows: readonly TransactionDto[],
  sort: SortState,
  tiers?: readonly TierDto[],
): TransactionDto[] {
  const byDefault = rows.toSorted(compareDefault);
  if (sort === null) return byDefault;
  const compare = comparatorFor(sort.key, tiers);
  const sign = sort.direction === 'ascending' ? 1 : -1;
  return byDefault.toSorted((a, b) => sign * compare(a, b));
}
