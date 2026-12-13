import type { RouteObject } from 'react-router';
import { ByRole, RequireAuth, RequireRole } from '@/auth/guards';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/states';
import { CampaignsPage } from '@/pages/campaigns/CampaignsPage';
import { MemberCampaignsPage } from '@/pages/campaigns/MemberCampaignsPage';
import { DashboardPage } from '@/pages/dashboard/DashboardPage';
import { LoginPage } from '@/pages/login/LoginPage';
import { MembersPage } from '@/pages/members/MembersPage';
import { MyTransactionsPage } from '@/pages/my-transactions/MyTransactionsPage';
import { TiersPage } from '@/pages/tiers/TiersPage';
import { TransactionsPage } from '@/pages/transactions/TransactionsPage';

function NotFoundPage() {
  return <PageHeader description="This page does not exist. Use the navigation to pick a page." />;
}

/**
 * Routes (SPEC 12 and 14). Everything except /login needs a session; admin-only and
 * member-only pages send the wrong role to the dashboard. /campaigns and /tiers render the
 * read-only member pages for MEMBER.
 */
export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      {
        path: 'transactions',
        element: (
          <RequireRole roles={['ADMIN']}>
            <TransactionsPage />
          </RequireRole>
        ),
      },
      {
        path: 'my-transactions',
        element: (
          <RequireRole roles={['MEMBER']}>
            <MyTransactionsPage />
          </RequireRole>
        ),
      },
      {
        path: 'members',
        element: (
          <RequireRole roles={['ADMIN']}>
            <MembersPage />
          </RequireRole>
        ),
      },
      {
        path: 'campaigns',
        element: <ByRole admin={<CampaignsPage />} member={<MemberCampaignsPage />} />,
      },
      { path: 'tiers', element: <ByRole admin={<TiersPage />} member={<TiersPage readOnly />} /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
