import type { PointsPreviewRequest, TransactionListQuery } from '@aitdemo/shared';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import {
  getDashboard,
  getMember,
  listCampaigns,
  listMembers,
  listTiers,
  listTransactions,
  previewPoints,
} from '@/api/endpoints';

/** TanStack Query keys and options, one place for every server-state read. */
export const queryKeys = {
  tiers: ['tiers'] as const,
  members: ['members'] as const,
  member: (id: string) => ['members', 'detail', id] as const,
  dashboard: ['dashboard'] as const,
  campaigns: ['campaigns'] as const,
  transactions: ['transactions'] as const,
  transactionLists: ['transactions', 'list'] as const,
  transactionList: (query: TransactionListQuery) => ['transactions', 'list', query] as const,
  pointsPreview: ['points-preview'] as const,
  pointsPreviewFor: (request: PointsPreviewRequest) => ['points-preview', request] as const,
};

export const tiersQuery = queryOptions({
  queryKey: queryKeys.tiers,
  queryFn: ({ signal }) => listTiers(signal),
});

export const membersQuery = queryOptions({
  queryKey: queryKeys.members,
  queryFn: ({ signal }) => listMembers(signal),
});

export function memberQuery(id: string) {
  return queryOptions({
    queryKey: queryKeys.member(id),
    queryFn: ({ signal }) => getMember(id, signal),
  });
}

export const dashboardQuery = queryOptions({
  queryKey: queryKeys.dashboard,
  queryFn: ({ signal }) => getDashboard(signal),
});

export const campaignsQuery = queryOptions({
  queryKey: queryKeys.campaigns,
  queryFn: ({ signal }) => listCampaigns(signal),
});

export function transactionsQuery(query: TransactionListQuery) {
  return queryOptions({
    queryKey: queryKeys.transactionList(query),
    queryFn: ({ signal }) => listTransactions(query, signal),
  });
}

export function pointsPreviewQuery(request: PointsPreviewRequest) {
  return queryOptions({
    queryKey: queryKeys.pointsPreviewFor(request),
    queryFn: ({ signal }) => previewPoints(request, signal),
    staleTime: 30_000,
  });
}

/**
 * Anything that changes how points are calculated or how rows are labelled (tiers, members,
 * campaigns) also invalidates the transaction list and cached previews.
 */
export async function invalidateConfigDependants(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.transactions }),
    queryClient.invalidateQueries({ queryKey: queryKeys.pointsPreview }),
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
  ]);
}

/**
 * After a tier is created or edited: the tier list itself, members (they show the tier name),
 * campaigns (their tier badges and the tier checkboxes), and everything that depends on the
 * configuration (transactions, previews, the dashboard's tier list).
 */
export async function invalidateTierDependants(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.tiers }),
    queryClient.invalidateQueries({ queryKey: queryKeys.members }),
    queryClient.invalidateQueries({ queryKey: queryKeys.campaigns }),
    invalidateConfigDependants(queryClient),
  ]);
}

/** Default QueryClient settings for the app (tests create their own with retries off). */
export function createQueryClientOptions() {
  return {
    defaultOptions: {
      queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 10_000 },
      mutations: { retry: 0 },
    },
  } as const;
}
