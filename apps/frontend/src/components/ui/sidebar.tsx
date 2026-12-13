import * as React from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { PanelLeftIcon } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/*
 * shadcn/ui sidebar (new-york, Tailwind v4), trimmed to the parts this app uses: provider,
 * sidebar (desktop panel that collapses to an icon rail, sheet on mobile), trigger, rail, inset,
 * header/content/footer, groups and menu buttons. Colours come from the --sidebar-* variables,
 * which index.css maps from tokens.css. Added here: the rail resizes the desktop sidebar
 * (drag, arrow keys, double-click to reset) and the width is remembered (SPEC 20.1).
 */

const SIDEBAR_COOKIE_NAME = 'sidebar_state';
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_WIDTH_MOBILE = '17rem';
const SIDEBAR_WIDTH_ICON = '3.25rem';
const SIDEBAR_KEYBOARD_SHORTCUT = 'b';

/** Desktop width in rem: dragged or keyed between MIN and MAX on the rail (SPEC 20.1). */
export const SIDEBAR_WIDTH_DEFAULT_REM = 16;
export const SIDEBAR_WIDTH_MIN_REM = 12;
export const SIDEBAR_WIDTH_MAX_REM = 24;
/** localStorage key of the remembered width (a number of rem, e.g. `"18.5"`). */
export const SIDEBAR_WIDTH_STORAGE_KEY = 'sidebar_width';
/** Arrow key step on the focused rail; Shift + arrow moves four steps. */
const SIDEBAR_WIDTH_STEP_REM = 1;
/** Pointer travel (px) before a press on the rail counts as a drag rather than a click. */
const SIDEBAR_DRAG_THRESHOLD_PX = 3;

type SidebarStyle = React.CSSProperties & Partial<Record<`--${string}`, string>>;

/** Clamps to the allowed range and rounds to 1/16 rem (one pixel at the default font size). */
export function clampSidebarWidth(rem: number): number {
  const clamped = Math.min(SIDEBAR_WIDTH_MAX_REM, Math.max(SIDEBAR_WIDTH_MIN_REM, rem));
  return Math.round(clamped * 16) / 16;
}

/** The remembered width, or the default when nothing (or nothing valid) is stored. */
export function readStoredSidebarWidth(): number {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const value = stored === null || stored.trim() === '' ? Number.NaN : Number(stored);
    return Number.isFinite(value) ? clampSidebarWidth(value) : SIDEBAR_WIDTH_DEFAULT_REM;
  } catch {
    return SIDEBAR_WIDTH_DEFAULT_REM;
  }
}

function storeSidebarWidth(rem: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(rem));
  } catch {
    // Storage can be unavailable (private mode, quota); the width then lasts for this visit only.
  }
}

/** Pixels per rem, from the root font size (16 unless the user changed it). */
function remInPixels(): number {
  const size = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

interface SidebarContextProps {
  state: 'expanded' | 'collapsed';
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
  /** Desktop width in rem. */
  width: number;
  /** Sets (clamped) and remembers the desktop width in rem. */
  setWidth: (rem: number) => void;
  /** True while the rail is being dragged (width transitions are switched off). */
  isResizing: boolean;
  setIsResizing: (resizing: boolean) => void;
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar(): SidebarContextProps {
  const context = React.useContext(SidebarContext);
  if (context === null) {
    throw new Error('useSidebar must be used within a SidebarProvider.');
  }
  return context;
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = React.useState(false);
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const open = openProp ?? internalOpen;

  const setOpen = React.useCallback(
    (value: boolean) => {
      if (setOpenProp === undefined) {
        setInternalOpen(value);
      } else {
        setOpenProp(value);
      }
      // Remembers the desktop state between visits.
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${String(value)}; path=/; max-age=${String(SIDEBAR_COOKIE_MAX_AGE)}`;
    },
    [setOpenProp],
  );

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) {
      setOpenMobile((current) => !current);
    } else {
      setOpen(!open);
    }
  }, [isMobile, open, setOpen]);

  // Ctrl/Cmd + B toggles the sidebar.
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [toggleSidebar]);

  const [width, setWidthState] = React.useState(readStoredSidebarWidth);
  const [isResizing, setIsResizing] = React.useState(false);
  const setWidth = React.useCallback((rem: number) => {
    const next = clampSidebarWidth(rem);
    setWidthState(next);
    storeSidebarWidth(next);
  }, []);

  const state = open ? 'expanded' : 'collapsed';
  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
      width,
      setWidth,
      isResizing,
      setIsResizing,
    }),
    [state, open, setOpen, isMobile, openMobile, toggleSidebar, width, setWidth, isResizing],
  );
  const wrapperStyle: SidebarStyle = {
    '--sidebar-width': `${String(width)}rem`,
    '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
    ...style,
  };

  return (
    <SidebarContext.Provider value={contextValue}>
      <TooltipProvider delayDuration={0}>
        <div
          data-slot="sidebar-wrapper"
          data-resizing={isResizing ? 'true' : undefined}
          style={wrapperStyle}
          className={cn(
            'group/sidebar-wrapper flex min-h-svh w-full data-[resizing=true]:cursor-col-resize data-[resizing=true]:select-none',
            className,
          )}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  );
}

function Sidebar({
  collapsible = 'icon',
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  collapsible?: 'offcanvas' | 'icon' | 'none';
}) {
  const { isMobile, state, openMobile, setOpenMobile, isResizing } = useSidebar();

  if (collapsible === 'none') {
    return (
      <div
        data-slot="sidebar"
        className={cn(
          'flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground',
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  }

  if (isMobile) {
    const mobileStyle: SidebarStyle = { '--sidebar-width': SIDEBAR_WIDTH_MOBILE };
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          className="w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground [&>button]:hidden"
          style={mobileStyle}
          side="left"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Pages of the rewards admin.</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <div
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={state}
      data-collapsible={state === 'collapsed' ? collapsible : ''}
      data-slot="sidebar"
    >
      {/* While the rail is dragged the width follows the pointer directly, without easing. */}
      <div
        data-slot="sidebar-gap"
        className={cn(
          'relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[collapsible=offcanvas]:w-0',
          isResizing && 'transition-none',
        )}
      />
      <div
        data-slot="sidebar-container"
        className={cn(
          'fixed inset-y-0 left-0 z-10 hidden h-svh w-(--sidebar-width) border-r border-sidebar-border transition-[left,width] duration-200 ease-linear group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] md:flex',
          isResizing && 'transition-none',
          className,
        )}
        {...props}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="flex h-full w-full flex-col bg-sidebar"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
  const { toggleSidebar, isMobile, open, openMobile } = useSidebar();
  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon-sm"
      aria-expanded={isMobile ? openMobile : open}
      className={className}
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeftIcon />
      <span className="sr-only">Toggle navigation</span>
    </Button>
  );
}

interface RailDrag {
  pointerId: number;
  startX: number;
  /** Rendered width (rem) when the press started: the icon rail's width when collapsed. */
  startWidth: number;
  dragging: boolean;
}

/**
 * The handle on the sidebar's right edge (SPEC 20.1), a focusable window splitter:
 * - drag: resizes the desktop sidebar between 12rem and 24rem (a collapsed sidebar opens);
 * - click: collapses or expands it, as before; double-click: back to the default 16rem;
 * - keyboard (focused): Left/Right resize by 1rem (Shift: 4rem), Home/End go to the minimum or
 *   maximum, Enter collapses or expands.
 * The width is remembered in localStorage. Nothing is rendered on mobile (the sheet).
 */
function SidebarRail({ className, ...props }: React.ComponentProps<'div'>) {
  const { toggleSidebar, isMobile, open, setOpen, width, setWidth, setIsResizing } = useSidebar();
  const drag = React.useRef<RailDrag | null>(null);
  /** Set after a drag so the click that ends it does not also collapse the sidebar. */
  const suppressClick = React.useRef(false);

  if (isMobile) {
    return null;
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (current.dragging) {
      suppressClick.current = true;
      setIsResizing(false);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = SIDEBAR_WIDTH_STEP_REM * (event.shiftKey ? 4 : 1);
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
        next = width + step;
        break;
      case 'ArrowLeft':
        next = width - step;
        break;
      case 'Home':
        next = SIDEBAR_WIDTH_MIN_REM;
        break;
      case 'End':
        next = SIDEBAR_WIDTH_MAX_REM;
        break;
      case 'Enter':
        event.preventDefault();
        toggleSidebar();
        return;
      default:
        return;
    }
    event.preventDefault();
    if (!open) {
      // A collapsed sidebar opens (at its remembered width) on Right/End; Left/Home do nothing.
      if (event.key === 'ArrowRight' || event.key === 'End') setOpen(true);
      return;
    }
    setWidth(next);
  }

  return (
    <div
      // A focusable window splitter (separator with a value, pointer and key handlers, a drawn
      // line); <hr> is a static, non-interactive separator, so it cannot stand in here.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize navigation"
      aria-valuemin={SIDEBAR_WIDTH_MIN_REM}
      aria-valuemax={SIDEBAR_WIDTH_MAX_REM}
      aria-valuenow={width}
      aria-valuetext={open ? `${String(width)} rem wide` : 'Collapsed'}
      tabIndex={0}
      data-sidebar="rail"
      data-slot="sidebar-rail"
      title="Drag to resize. Click to collapse or expand. Double-click to reset the width."
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: open ? width : Number.parseFloat(SIDEBAR_WIDTH_ICON),
          dragging: false,
        };
        suppressClick.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (current?.pointerId !== event.pointerId) return;
        const deltaPx = event.clientX - current.startX;
        if (!current.dragging) {
          if (Math.abs(deltaPx) < SIDEBAR_DRAG_THRESHOLD_PX) return;
          current.dragging = true;
          setIsResizing(true);
          if (!open) setOpen(true);
        }
        setWidth(current.startWidth + deltaPx / remInPixels());
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={(event) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        // The second click of a double-click is left to onDoubleClick.
        if (event.detail > 1) return;
        toggleSidebar();
      }}
      onDoubleClick={() => {
        setWidth(SIDEBAR_WIDTH_DEFAULT_REM);
        setOpen(true);
      }}
      onKeyDown={handleKeyDown}
      className={cn(
        'absolute inset-y-0 right-0 z-20 flex w-4 translate-x-1/2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:transition-colors hover:after:bg-sidebar-border focus-visible:after:w-[3px] focus-visible:after:bg-sidebar-ring group-data-[state=collapsed]:cursor-e-resize group-data-[resizing=true]/sidebar-wrapper:after:bg-sidebar-ring',
        className,
      )}
      {...props}
    />
  );
}

function SidebarInset({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-inset"
      className={cn('relative flex w-full min-w-0 flex-1 flex-col bg-background', className)}
      {...props}
    />
  );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn('flex flex-col gap-2 p-2', className)}
      {...props}
    />
  );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn('flex flex-col gap-2 p-2', className)}
      {...props}
    />
  );
}

function SidebarSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="sidebar-separator"
      data-sidebar="separator"
      className={cn('mx-2 w-auto bg-sidebar-border', className)}
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        className,
      )}
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn('relative flex w-full min-w-0 flex-col p-2', className)}
      {...props}
    />
  );
}

function SidebarGroupLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-label"
      data-sidebar="group-label"
      className={cn(
        'flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 transition-[margin,opacity] duration-200 ease-linear group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn('w-full text-sm', className)}
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn('flex w-full min-w-0 flex-col gap-1', className)}
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  );
}

/** Active item: brand orange surface with dark ink text (--sidebar-primary / -foreground). */
const sidebarMenuButtonVariants = cva(
  'peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-sidebar-primary data-[active=true]:font-semibold data-[active=true]:text-sidebar-primary-foreground data-[active=true]:shadow-[inset_3px_0_0_var(--sidebar-primary-edge)] data-[active=true]:hover:bg-sidebar-primary-hover group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:p-2.5! [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0',
  {
    variants: {
      size: {
        default: 'h-9 text-sm',
        sm: 'h-7 text-xs',
        lg: 'h-12 text-sm group-data-[collapsible=icon]:p-0!',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

function SidebarMenuButton({
  asChild = false,
  isActive = false,
  size = 'default',
  tooltip,
  className,
  ...props
}: React.ComponentProps<'button'> & {
  asChild?: boolean;
  isActive?: boolean;
  tooltip?: string;
} & VariantProps<typeof sidebarMenuButtonVariants>) {
  const Comp = asChild ? Slot.Root : 'button';
  const { isMobile, state } = useSidebar();

  const button = (
    <Comp
      data-slot="sidebar-menu-button"
      data-sidebar="menu-button"
      data-size={size}
      data-active={isActive}
      className={cn(sidebarMenuButtonVariants({ size }), className)}
      {...props}
    />
  );

  if (tooltip === undefined) {
    return button;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" align="center" hidden={state !== 'collapsed' || isMobile}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
};
