import type { AuthUser, UserRole } from '@aitdemo/shared';
import { useQuery } from '@tanstack/react-query';
import { LogOutIcon } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/api/client';
import { memberQuery } from '@/api/queries';
import { useAuth, useSignedInUser } from '@/auth/auth-context';
import { avatarColorIndex, initials, roleLabel } from '@/auth/roles';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/** Fill and initials colour per palette slot (`--color-avatar-1..4`). */
const AVATAR_COLORS: Readonly<Record<number, string>> = {
  1: 'bg-avatar-1 text-avatar-1-foreground',
  2: 'bg-avatar-2 text-avatar-2-foreground',
  3: 'bg-avatar-3 text-avatar-3-foreground',
  4: 'bg-avatar-4 text-avatar-4-foreground',
};

/** Initials on a colour picked deterministically from the username (no photos). */
export function UserAvatar({
  user,
  className,
}: {
  user: Pick<AuthUser, 'username' | 'displayName'>;
  className?: string;
}) {
  const slot = avatarColorIndex(user.username);
  return (
    <Avatar className={className} data-avatar-color={slot}>
      <AvatarFallback className={AVATAR_COLORS[slot]}>{initials(user.displayName)}</AvatarFallback>
    </Avatar>
  );
}

/** "Admin" or "User". */
export function RoleBadge({ role, className }: { role: UserRole; className?: string }) {
  return (
    <Badge
      variant={role === 'ADMIN' ? 'secondary' : 'outline'}
      data-role={role}
      className={className}
    >
      {roleLabel(role)}
    </Badge>
  );
}

/** "M-001 · Silver" for a member user (the tier once the member has loaded). */
function LinkedMember({ memberId }: { memberId: string }) {
  const member = useQuery(memberQuery(memberId));
  const text = member.data === undefined ? memberId : `${member.data.id} · ${member.data.tierName}`;
  return (
    <p className="text-xs text-muted-foreground" data-testid="linked-member">
      {text}
    </p>
  );
}

/**
 * Avatar button at the right of the top bar (SPEC 13.6), the only avatar in the app (SPEC 20.3:
 * the sidebar has no user block). Opens a menu with the display name, username, role badge, the
 * linked member for a User, and Sign out.
 */
export function UserMenu() {
  const user = useSignedInUser();
  const { signOut } = useAuth();

  /**
   * Clearing the session is enough: RequireAuth then redirects to /login. (Navigating here as
   * well would race with that redirect: /login would briefly still see the old user.)
   */
  async function handleSignOut() {
    try {
      await signOut();
    } catch (error) {
      // The local session is cleared either way; tell the user the server call failed.
      toast.error(errorMessage(error));
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="inverse"
          size="icon"
          aria-label={`Account: ${user.displayName}`}
          data-testid="user-menu-trigger"
          className="rounded-full"
        >
          <UserAvatar user={user} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-1 text-foreground">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold">{user.displayName}</span>
            <RoleBadge role={user.role} />
          </span>
          <span className="text-xs font-normal text-muted-foreground">{user.username}</span>
          {user.memberId === null ? null : <LinkedMember memberId={user.memberId} />}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onSelect={() => {
              void handleSignOut();
            }}
          >
            <LogOutIcon aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
