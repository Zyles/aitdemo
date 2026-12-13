import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import { deleteMember } from '@/api/endpoints';
import { membersQuery, queryKeys } from '@/api/queries';
import { ConfirmDeleteDialog } from '@/components/ConfirmDeleteDialog';
import { TierBadge } from '@/components/domain-badges';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableMessageRow,
  TableSkeletonRows,
} from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { MemberDialog } from '@/pages/members/MemberDialog';

const COLUMNS = 5;

export function MembersPage() {
  const queryClient = useQueryClient();
  const members = useQuery(membersQuery);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        description="Members earn points at the rate of their tier."
        action={
          <MemberDialog
            trigger={
              <Button>
                <PlusIcon aria-hidden="true" />
                New member
              </Button>
            }
          />
        }
      />
      <Card className="py-2">
        <CardContent className="px-2">
          <Table aria-busy={members.isPending}>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Member ID</TableHead>
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col">Tier</TableHead>
                <TableHead scope="col">Created</TableHead>
                <TableHead scope="col" className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.isPending ? (
                <TableSkeletonRows columns={COLUMNS} />
              ) : members.isError ? (
                <TableMessageRow columns={COLUMNS}>
                  <ErrorState
                    title="Could not load members"
                    error={members.error}
                    onRetry={() => {
                      void members.refetch();
                    }}
                  />
                </TableMessageRow>
              ) : members.data.length === 0 ? (
                <TableMessageRow columns={COLUMNS}>
                  <EmptyState title="No members yet" description="Create the first member." />
                </TableMessageRow>
              ) : (
                members.data.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="font-mono text-xs font-medium">{member.id}</TableCell>
                    <TableCell>{member.name}</TableCell>
                    <TableCell>
                      <TierBadge tierCode={member.tierCode} tierName={member.tierName} />
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {member.createdAt.slice(0, 10)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <MemberDialog
                          member={member}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit member ${member.id}`}
                              title={`Edit member ${member.id}`}
                            >
                              <PencilIcon />
                            </Button>
                          }
                        />
                        <ConfirmDeleteDialog
                          triggerLabel={`Delete member ${member.id}`}
                          title={`Delete member ${member.id}?`}
                          description={`${member.name} will be removed. Members with transactions cannot be deleted.`}
                          onConfirm={() => deleteMember(member.id)}
                          onDeleted={() => {
                            toast.success(`Member ${member.id} deleted`);
                            void queryClient.invalidateQueries({ queryKey: queryKeys.members });
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
