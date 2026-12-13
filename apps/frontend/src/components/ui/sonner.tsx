import type * as React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** shadcn/ui toaster, themed from the design tokens through the shadcn variables. */
function Toaster(props: ToasterProps) {
  const style: React.CSSProperties & Record<`--${string}`, string> = {
    '--normal-bg': 'var(--popover)',
    '--normal-text': 'var(--popover-foreground)',
    '--normal-border': 'var(--border)',
    '--success-bg': 'var(--color-success-subtle)',
    '--success-text': 'var(--color-success)',
    '--success-border': 'var(--color-success)',
    '--error-bg': 'var(--color-danger-subtle)',
    '--error-text': 'var(--color-danger)',
    '--error-border': 'var(--color-danger)',
  };
  return <Sonner theme="light" className="toaster group" richColors style={style} {...props} />;
}

export { Toaster };
