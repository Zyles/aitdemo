import {
  formatMultiplier,
  formatPoints,
  formatSek,
  type CampaignDto,
  type DashboardDto,
  type DashboardMember,
  type DashboardTopMember,
  type TierDto,
  type TransactionDto,
} from '@aitdemo/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightIcon,
  BadgePercentIcon,
  CoinsIcon,
  GaugeIcon,
  ReceiptTextIcon,
  SparklesIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { dashboardQuery, tiersQuery } from '@/api/queries';
import { useSignedInUser } from '@/auth/auth-context';
import { CampaignTiers, TierBadge, TransactionPoints } from '@/components/domain-badges';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PointsByMonthChart, PointsByTierChart } from '@/pages/dashboard/DashboardCharts';
import { countLabel, formatAverage, formatTierRate } from '@/pages/dashboard/dashboard-format';

interface Kpi {
  key: string;
  label: string;
  value: string;
  icon: LucideIcon;
  note?: string;
}

/** The KPI cards for a response: Members only in ALL scope (ADMIN). */
export function kpisFor(dashboard: DashboardDto): Kpi[] {
  const { kpis } = dashboard;
  const cards: Kpi[] = [
    {
      key: 'total-points',
      label: 'Total points',
      value: formatPoints(kpis.totalPoints),
      icon: CoinsIcon,
    },
    {
      key: 'transactions',
      label: 'Transactions',
      value: formatPoints(kpis.transactionCount),
      icon: ReceiptTextIcon,
    },
    {
      key: 'total-spend',
      label: 'Total spend',
      value: formatSek(kpis.totalAmountMinor),
      icon: WalletIcon,
    },
    {
      key: 'average-points',
      label: 'Average points per transaction',
      value: formatAverage(kpis.averagePoints),
      icon: GaugeIcon,
    },
    {
      key: 'campaign-bonus',
      label: 'Campaign bonus points',
      value: formatPoints(kpis.campaignBonusPoints),
      icon: SparklesIcon,
      note: `from ${countLabel(kpis.campaignTransactionCount, 'campaign transaction', 'campaign transactions')}`,
    },
  ];
  if (dashboard.scope === 'ALL' && kpis.memberCount !== null) {
    cards.push({
      key: 'members',
      label: 'Members',
      value: formatPoints(kpis.memberCount),
      icon: UsersIcon,
    });
  }
  return cards;
}

function KpiCards({ dashboard }: { dashboard: DashboardDto }) {
  return (
    <dl aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {kpisFor(dashboard).map((kpi) => (
        <Card key={kpi.key} data-testid={`kpi-${kpi.key}`} className="gap-2 py-4">
          <div className="flex items-center justify-between gap-2 px-4">
            <dt className="text-sm text-muted-foreground">{kpi.label}</dt>
            <kpi.icon aria-hidden="true" className="size-4 text-muted-foreground" />
          </div>
          <dd className="flex flex-col px-4">
            <span data-testid="kpi-value" className="text-2xl font-semibold tabular-nums">
              {kpi.value}
            </span>
            {kpi.note === undefined ? null : (
              <span className="text-xs text-muted-foreground">{kpi.note}</span>
            )}
          </dd>
        </Card>
      ))}
    </dl>
  );
}

/** MEMBER scope: who the numbers are for, their tier and its earn rate. */
function MemberHeaderCard({ member }: { member: DashboardMember }) {
  return (
    <Card data-testid="member-header" className="gap-1 py-4">
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4">
        <TierBadge tierCode={member.tierCode} tierName={member.tierName} />
        <p className="font-medium">{formatTierRate(member.tierName, member.earnRateMilli)}</p>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono text-xs">{member.id}</span> · {member.name}
        </p>
      </CardContent>
    </Card>
  );
}

function SectionCard({
  title,
  description,
  action,
  className,
  children,
  testId,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <Card className={className} data-testid={testId}>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description === undefined ? null : <CardDescription>{description}</CardDescription>}
        {action === undefined ? null : <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function RecentTransactions({
  transactions,
  showMember,
  viewAllPath,
}: {
  transactions: readonly TransactionDto[];
  showMember: boolean;
  viewAllPath: string;
}) {
  return (
    <SectionCard
      title="Recent transactions"
      description="The five newest."
      testId="recent-transactions"
      className="lg:col-span-2"
      action={
        <Button asChild variant="outline" size="sm">
          <Link to={viewAllPath}>
            View all
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Button>
      }
    >
      {/*
        Compact: the card is two thirds wide and the points carry the campaign badge, so the
        cells are narrower and the ID header is short ("Transaction ID" to screen readers).
      */}
      <Table className="[&_td]:px-2 [&_th]:px-2">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" aria-label="Transaction ID">
              ID
            </TableHead>
            <TableHead scope="col">Date</TableHead>
            {showMember ? <TableHead scope="col">Member</TableHead> : null}
            <TableHead scope="col" className="text-right">
              Amount
            </TableHead>
            <TableHead scope="col" className="text-right">
              Points
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {transactions.map((transaction) => (
            <TableRow key={transaction.id} data-testid={`recent-${transaction.id}`}>
              <TableCell className="max-w-56 font-mono text-xs font-medium">
                <span className="block truncate" title={transaction.id}>
                  {transaction.id}
                </span>
              </TableCell>
              <TableCell className="tabular-nums">{transaction.transactionDate}</TableCell>
              {showMember ? (
                <TableCell>
                  <span className="font-mono text-xs">{transaction.memberId}</span>
                  <span className="ml-2 text-muted-foreground">{transaction.memberName}</span>
                </TableCell>
              ) : null}
              <TableCell className="text-right tabular-nums">
                {formatSek(transaction.amountMinor)}
              </TableCell>
              <TableCell className="text-right">
                <TransactionPoints transaction={transaction} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  );
}

function TopMembers({ members }: { members: readonly DashboardTopMember[] }) {
  return (
    <SectionCard title="Top members" description="By points, all time." testId="top-members">
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">No members with points yet.</p>
      ) : (
        <ol className="flex flex-col divide-y">
          {members.map((member, index) => (
            <li key={member.memberId} className="flex items-center gap-3 py-2 first:pt-0">
              <span className="w-5 text-sm font-semibold text-muted-foreground tabular-nums">
                {String(index + 1)}.
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{member.memberName}</p>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{member.memberId}</span> · {member.tierName} ·{' '}
                  {countLabel(member.transactionCount, 'transaction', 'transactions')}
                </p>
              </div>
              <span className="font-semibold tabular-nums">{formatPoints(member.points)} pts</span>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}

function ActiveCampaigns({
  campaigns,
  tiers,
  className,
  memberScope,
}: {
  campaigns: readonly CampaignDto[];
  tiers: readonly TierDto[] | undefined;
  className?: string | undefined;
  memberScope: boolean;
}) {
  return (
    <SectionCard
      title="Active campaigns"
      description={memberScope ? 'Campaigns for your tier.' : 'Running or scheduled.'}
      testId="active-campaigns"
      className={className}
    >
      {campaigns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active campaigns.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {campaigns.map((campaign) => (
            <li key={campaign.id} className="flex flex-col gap-1.5 py-2 first:pt-0">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{campaign.name}</p>
                <Badge variant="campaign">
                  <BadgePercentIcon aria-hidden="true" />
                  {formatMultiplier(campaign.multiplierMilli)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {campaign.startDate} – {campaign.endDate}
              </p>
              <CampaignTiers campaign={campaign} tiers={tiers} />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" data-testid="dashboard-loading" className="flex flex-col gap-6">
      <span className="sr-only">Loading the dashboard…</span>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

function DashboardContent({ dashboard }: { dashboard: DashboardDto }) {
  const tiers = useQuery(tiersQuery);
  const isAdmin = dashboard.scope === 'ALL';
  const hasTransactions = dashboard.kpis.transactionCount > 0;
  const viewAllPath = isAdmin ? '/transactions' : '/my-transactions';

  return (
    <>
      {dashboard.member === null ? null : <MemberHeaderCard member={dashboard.member} />}
      <KpiCards dashboard={dashboard} />
      <div className="grid gap-4 lg:grid-cols-3">
        {hasTransactions ? (
          <>
            <SectionCard
              title="Points by month"
              description="Base points and campaign bonus, stacked."
              testId="points-by-month"
              className="lg:col-span-2"
            >
              <PointsByMonthChart months={dashboard.pointsByMonth} />
            </SectionCard>
            {isAdmin ? (
              <SectionCard
                title="Points by tier"
                description="By the tier at the time of purchase."
                testId="points-by-tier"
              >
                <PointsByTierChart tiers={dashboard.pointsByTier} />
              </SectionCard>
            ) : (
              <ActiveCampaigns campaigns={dashboard.campaigns} tiers={tiers.data} memberScope />
            )}
            <RecentTransactions
              transactions={dashboard.recentTransactions}
              showMember={isAdmin}
              viewAllPath={viewAllPath}
            />
            {isAdmin ? <TopMembers members={dashboard.topMembers} /> : null}
          </>
        ) : (
          <>
            <Card className="py-10 lg:col-span-2" data-testid="dashboard-empty">
              <EmptyState
                title="No transactions yet"
                description={
                  isAdmin
                    ? 'Register the first transaction on the Transactions page.'
                    : 'Your purchases and their points show up here.'
                }
              />
            </Card>
            {isAdmin ? null : (
              <ActiveCampaigns campaigns={dashboard.campaigns} tiers={tiers.data} memberScope />
            )}
          </>
        )}
        {isAdmin ? (
          <ActiveCampaigns
            campaigns={dashboard.campaigns}
            tiers={tiers.data}
            memberScope={false}
            className={hasTransactions ? 'lg:col-span-3' : undefined}
          />
        ) : null}
      </div>
    </>
  );
}

/**
 * Landing page for both roles (SPEC 14). ADMIN sees the whole shop; MEMBER sees their own
 * numbers (the backend scopes the response by the session). Skeleton while loading, an error
 * with retry, and an empty state without transactions.
 */
export function DashboardPage() {
  const user = useSignedInUser();
  const dashboard = useQuery(dashboardQuery);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-semibold">Hello, {user.displayName}</h2>
        <p className="text-sm text-muted-foreground">
          {user.role === 'ADMIN'
            ? 'The whole shop at a glance, all time.'
            : 'Your points at a glance, all time.'}
        </p>
      </div>
      {dashboard.isPending ? (
        <DashboardSkeleton />
      ) : dashboard.isError ? (
        <Card className="py-10">
          <ErrorState
            title="Could not load the dashboard"
            error={dashboard.error}
            onRetry={() => {
              void dashboard.refetch();
            }}
          />
        </Card>
      ) : (
        <DashboardContent dashboard={dashboard.data} />
      )}
    </div>
  );
}
