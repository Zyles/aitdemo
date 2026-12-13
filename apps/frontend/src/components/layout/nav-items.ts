import { USER_ROLES, type UserRole } from '@aitdemo/shared';
import {
  BadgePercentIcon,
  LayersIcon,
  LayoutDashboardIcon,
  ReceiptTextIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { matchPath } from 'react-router';

export interface NavItem {
  /** Route path. */
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Roles that see this item (SPEC 12). */
  readonly roles: readonly UserRole[];
  /** Match the path exactly (the home route). */
  readonly end: boolean;
}

const ADMIN_ONLY: readonly UserRole[] = ['ADMIN'];
const MEMBER_ONLY: readonly UserRole[] = ['MEMBER'];

/**
 * Every sidebar item, in display order. ADMIN: Dashboard, Transactions, Members, Campaigns,
 * Tiers. MEMBER: Dashboard, My transactions, Campaigns (read-only), Rates (read-only tiers).
 * Campaigns and /tiers are shared routes that render a read-only page for MEMBER.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboardIcon, roles: USER_ROLES, end: true },
  {
    to: '/transactions',
    label: 'Transactions',
    icon: ReceiptTextIcon,
    roles: ADMIN_ONLY,
    end: false,
  },
  {
    to: '/my-transactions',
    label: 'My transactions',
    icon: ReceiptTextIcon,
    roles: MEMBER_ONLY,
    end: false,
  },
  { to: '/members', label: 'Members', icon: UsersIcon, roles: ADMIN_ONLY, end: false },
  { to: '/campaigns', label: 'Campaigns', icon: BadgePercentIcon, roles: USER_ROLES, end: false },
  { to: '/tiers', label: 'Tiers', icon: LayersIcon, roles: ADMIN_ONLY, end: false },
  { to: '/tiers', label: 'Rates', icon: LayersIcon, roles: MEMBER_ONLY, end: false },
];

export function navItemsForRole(role: UserRole, items: readonly NavItem[] = NAV_ITEMS): NavItem[] {
  return items.filter((item) => item.roles.includes(role));
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return matchPath({ path: item.to, end: item.end }, pathname) !== null;
}

/** Title for the top bar: the role's active nav item, or "Page not found". */
export function pageTitle(pathname: string, role: UserRole): string {
  return (
    navItemsForRole(role).find((item) => isNavItemActive(item, pathname))?.label ?? 'Page not found'
  );
}
