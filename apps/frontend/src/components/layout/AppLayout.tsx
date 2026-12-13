import { NavLink, Outlet, useLocation } from 'react-router';
import { useSignedInUser } from '@/auth/auth-context';
import { isNavItemActive, navItemsForRole, pageTitle } from '@/components/layout/nav-items';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { UserMenu } from '@/components/layout/UserMenu';
import {
  Sidebar,
  SidebarContent,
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
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';

/**
 * The brand band at the top of the sidebar. The supplied logo is a white wordmark with the
 * orange mark on a transparent background, so it sits on the ink (inverse) surface; on a light
 * surface the wordmark would be invisible. The logo is shown as supplied, never recoloured; in
 * the collapsed icon rail it is cropped (object-position) to show only the orange mark.
 */
function BrandBand() {
  const { setOpenMobile } = useSidebar();
  return (
    // -mr-px: the band covers the sidebar's right border, so band and top bar meet without a seam.
    <SidebarHeader className="relative z-10 -mr-px p-0" data-testid="brand-band">
      <NavLink
        to="/"
        data-surface="inverse"
        onClick={() => {
          setOpenMobile(false);
        }}
        className="flex h-14 items-center gap-3 overflow-hidden border-b border-inverse-border bg-inverse px-4 text-inverse-foreground group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
      >
        <img
          src="/logo.svg"
          alt="awardit"
          width={138}
          height={31}
          className="h-[31px] w-[138px] max-w-none shrink-0 object-cover group-data-[collapsible=icon]:w-[30px] group-data-[collapsible=icon]:object-[77%_50%]"
        />
        <span className="sr-only">Home</span>
      </NavLink>
    </SidebarHeader>
  );
}

function MainNav() {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const user = useSignedInUser();
  return (
    <SidebarGroup>
      <SidebarGroupLabel>
        {user.role === 'ADMIN' ? 'Rewards admin' : 'My rewards'}
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <nav aria-label="Main">
          <SidebarMenu>
            {navItemsForRole(user.role).map((item) => (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton
                  asChild
                  isActive={isNavItemActive(item, pathname)}
                  tooltip={item.label}
                >
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={() => {
                      setOpenMobile(false);
                    }}
                  >
                    <item.icon aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * Shared layout for signed-in users: left sidebar (brand band and the role's nav) that collapses
 * to an icon rail and can be resized by dragging its edge on desktop, and becomes a sheet on
 * narrow screens; the top bar with the sidebar trigger and page title on the left, theme toggle
 * and the one avatar menu on the right; the page in the main area.
 */
export function AppLayout() {
  const { pathname } = useLocation();
  const user = useSignedInUser();
  const title = pageTitle(pathname, user.role);
  return (
    <SidebarProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <Sidebar collapsible="icon">
        <BrandBand />
        <SidebarContent>
          <MainNav />
        </SidebarContent>
        {/* No user block here: the avatar and its menu live only in the top bar (SPEC 20.3). */}
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        {/*
          Top bar: the same ink (inverse) surface, height and bottom border as the brand band, so
          the two read as one strip across the top. Everything in it uses the inverse tokens.
        */}
        <header
          data-surface="inverse"
          data-testid="top-bar"
          className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-inverse-border bg-inverse px-4 text-inverse-foreground sm:px-6"
        >
          <SidebarTrigger variant="inverse" className="-ml-1.5" />
          <span aria-hidden="true" className="h-5 w-px bg-inverse-border" />
          <h1 className="text-base font-semibold">{title}</h1>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 focus-visible:outline-none sm:px-6"
        >
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
