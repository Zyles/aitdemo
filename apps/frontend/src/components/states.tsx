import type * as React from 'react';
import { AlertTriangleIcon, InboxIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';
import { errorMessage } from '@/api/client';

/** Placeholder rows while a table loads. */
export function TableSkeletonRows({ columns, rows = 4 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <TableRow key={row} aria-hidden="true" data-testid="skeleton-row">
          {Array.from({ length: columns }, (__, column) => (
            <TableCell key={column}>
              <Skeleton className="h-4 w-full max-w-28" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

/** A full-width row with a message, used for empty and error states inside tables. */
export function TableMessageRow({
  columns,
  children,
}: {
  columns: number;
  children: React.ReactNode;
}) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={columns} className="py-10 whitespace-normal">
        {children}
      </TableCell>
    </TableRow>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <InboxIcon aria-hidden="true" className="size-6 text-muted-foreground" />
      <p className="font-medium">{title}</p>
      {description === undefined ? null : (
        <p className="text-sm text-muted-foreground">{description}</p>
      )}
    </div>
  );
}

export function ErrorState({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 text-center">
      <AlertTriangleIcon aria-hidden="true" className="size-6 text-danger" />
      <p className="font-medium text-danger">{title}</p>
      <p className="text-sm text-muted-foreground">{errorMessage(error)}</p>
      {onRetry === undefined ? null : (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Inline error box for dialogs and forms (form-level and server errors). */
export function InlineAlert({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <div
      id={id}
      role="alert"
      className="rounded-md border border-danger bg-danger-subtle px-3 py-2 text-sm text-danger"
    >
      {children}
    </div>
  );
}

/** Intro line under the top bar (which holds the page title, an h1) plus an optional action. */
export function PageHeader({
  description,
  action,
}: {
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-muted-foreground">{description}</p>
      {action}
    </div>
  );
}
