import { formatPoints, type DashboardMonth, type DashboardTier } from '@aitdemo/shared';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';

const MONTH_CONFIG = {
  base: { label: 'Points', color: 'var(--chart-1)' },
  bonus: { label: 'Campaign bonus', color: 'var(--chart-2)' },
} as const satisfies ChartConfig;

const TIER_CONFIG = {
  points: { label: 'Points', color: 'var(--chart-1)' },
} as const satisfies ChartConfig;

/** Tier bars in the tier's chart colour (`--chart-3` Silver, `--chart-4` Gold, else `--chart-5`). */
export function tierChartColor(tierCode: string): string {
  if (tierCode === 'SILVER') return 'var(--chart-3)';
  if (tierCode === 'GOLD') return 'var(--chart-4)';
  return 'var(--chart-5)';
}

/**
 * Bar shape for the tier chart: each bar in its tier's colour (recharts 3 replaces the
 * deprecated `Cell` with the `shape` prop). `tierCodes` is in data order.
 */
function tierBarShape(tierCodes: readonly string[]) {
  return function TierBar(bar: BarShapeProps) {
    return (
      <Rectangle
        x={bar.x}
        y={bar.y}
        width={bar.width}
        height={bar.height}
        radius={[4, 4, 0, 0]}
        fill={tierChartColor(tierCodes[bar.index] ?? '')}
      />
    );
  };
}

/**
 * Points per month: the base points and the campaign bonus stacked, so the bar is the month's
 * total. The visually hidden table is the text alternative (the chart is aria-hidden).
 */
export function PointsByMonthChart({ months }: { months: readonly DashboardMonth[] }) {
  const data = months.map((month) => ({
    label: month.month,
    base: month.points - month.bonusPoints,
    bonus: month.bonusPoints,
  }));
  return (
    <figure className="flex flex-col gap-3">
      <ChartContainer>
        <BarChart
          data={data}
          accessibilityLayer={false}
          maxBarSize={72}
          margin={{ top: 8, right: 8, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={44} allowDecimals={false} />
          <ChartTooltip
            content={<ChartTooltipContent config={MONTH_CONFIG} valueFormatter={formatPoints} />}
          />
          <Bar dataKey="base" stackId="points" fill={MONTH_CONFIG.base.color} />
          <Bar
            dataKey="bonus"
            stackId="points"
            fill={MONTH_CONFIG.bonus.color}
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ChartContainer>
      <ChartLegend config={MONTH_CONFIG} />
      <table className="sr-only" data-testid="points-by-month-table">
        <caption>Points by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Points</th>
            <th scope="col">Of which campaign bonus</th>
            <th scope="col">Transactions</th>
          </tr>
        </thead>
        <tbody>
          {months.map((month) => (
            <tr key={month.month}>
              <th scope="row">{month.month}</th>
              <td>{formatPoints(month.points)}</td>
              <td>{formatPoints(month.bonusPoints)}</td>
              <td>{String(month.transactionCount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Points per tier (ADMIN), one bar per tier in the tier's colour, plus the text alternative. */
export function PointsByTierChart({ tiers }: { tiers: readonly DashboardTier[] }) {
  const data = tiers.map((tier) => ({
    label: tier.tierName,
    tierCode: tier.tierCode,
    points: tier.points,
  }));
  return (
    <figure className="flex flex-col gap-3">
      <ChartContainer>
        <BarChart
          data={data}
          accessibilityLayer={false}
          maxBarSize={72}
          margin={{ top: 8, right: 8, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={44} allowDecimals={false} />
          <ChartTooltip
            content={<ChartTooltipContent config={TIER_CONFIG} valueFormatter={formatPoints} />}
          />
          <Bar dataKey="points" shape={tierBarShape(data.map((entry) => entry.tierCode))} />
        </BarChart>
      </ChartContainer>
      <table className="sr-only" data-testid="points-by-tier-table">
        <caption>Points by tier</caption>
        <thead>
          <tr>
            <th scope="col">Tier</th>
            <th scope="col">Points</th>
            <th scope="col">Transactions</th>
          </tr>
        </thead>
        <tbody>
          {tiers.map((tier) => (
            <tr key={tier.tierCode}>
              <th scope="row">{tier.tierName}</th>
              <td>{formatPoints(tier.points)}</td>
              <td>{String(tier.transactionCount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
