import type * as React from 'react';
import { ResponsiveContainer, Tooltip, type TooltipPayload } from 'recharts';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui chart, trimmed: a sized, token-themed container around a recharts chart, the
 * tooltip, and a small HTML legend. Series colours come from the `--chart-1..5` tokens
 * (`var(--chart-n)`), so the chart follows the light and dark theme.
 */
export interface ChartSeries {
  readonly label: string;
  /** A CSS colour, normally `var(--chart-n)`. */
  readonly color: string;
}

export type ChartConfig = Readonly<Record<string, ChartSeries>>;

/**
 * Sized container. `initialDimension` lets the chart draw before the first ResizeObserver
 * callback (and in jsdom, which never measures). The chart itself is hidden from assistive
 * technology: every chart in the app has a text alternative (a visually hidden table) next to it.
 */
function ChartContainer({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & { children: React.ReactElement }) {
  return (
    <div
      data-slot="chart"
      aria-hidden="true"
      className={cn(
        'h-64 w-full text-xs',
        '[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground',
        '[&_.recharts-cartesian-grid_line]:stroke-border',
        '[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted',
        '[&_.recharts-surface]:outline-hidden',
        className,
      )}
      {...props}
    >
      <ResponsiveContainer initialDimension={{ width: 520, height: 256 }}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}

const ChartTooltip = Tooltip;

interface ChartTooltipContentProps {
  /** Set by recharts when it clones the element. */
  active?: boolean;
  payload?: TooltipPayload;
  label?: string | number;
  config: ChartConfig;
  labelFormatter?: (label: string) => string;
  valueFormatter?: (value: number) => string;
}

function entryValue(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/** Tooltip box on the popover surface: the label, then one row per series with its swatch. */
function ChartTooltipContent({
  active,
  payload,
  label,
  config,
  labelFormatter,
  valueFormatter = String,
}: ChartTooltipContentProps) {
  if (active !== true || payload === undefined || payload.length === 0) return null;
  const title = label === undefined ? '' : String(label);
  return (
    <div className="grid min-w-36 gap-1.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      {title === '' ? null : (
        <p className="font-medium">
          {labelFormatter === undefined ? title : labelFormatter(title)}
        </p>
      )}
      {payload.map((entry) => {
        const key = typeof entry.dataKey === 'string' ? entry.dataKey : String(entry.name ?? '');
        const series = config[key];
        return (
          <div key={key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-[2px]"
              style={{ backgroundColor: series?.color ?? entry.color }}
            />
            <span className="text-muted-foreground">{series?.label ?? key}</span>
            <span className="ml-auto font-mono font-medium tabular-nums">
              {valueFormatter(entryValue(entry.value))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Legend as plain HTML under the chart (the chart itself is aria-hidden). */
function ChartLegend({ config, className }: { config: ChartConfig; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center justify-center gap-4 text-xs', className)}>
      {Object.entries(config).map(([key, series]) => (
        <li key={key} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-[2px]"
            style={{ backgroundColor: series.color }}
          />
          {series.label}
        </li>
      ))}
    </ul>
  );
}

export { ChartContainer, ChartLegend, ChartTooltip, ChartTooltipContent };
