import { useMutation } from '@tanstack/react-query';
import { TrashIcon } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/api/client';
import { InlineAlert } from '@/components/states';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

interface ConfirmDeleteDialogProps {
  /** Accessible name of the trigger button, for example "Delete member M-001". */
  triggerLabel: string;
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
  onDeleted: () => void;
}

/**
 * Delete with confirmation. A refused delete (for example `409 CONFLICT` for a member with
 * transactions) keeps the dialog open and shows the server message in an alert.
 */
export function ConfirmDeleteDialog({
  triggerLabel,
  title,
  description,
  onConfirm,
  onDeleted,
}: ConfirmDeleteDialogProps) {
  const [open, setOpen] = useState(false);
  const mutation = useMutation({ mutationFn: onConfirm });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          mutation.reset();
        }
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={triggerLabel} title={triggerLabel}>
          <TrashIcon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {mutation.isError ? <InlineAlert>{errorMessage(mutation.error)}</InlineAlert> : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{mutation.isError ? 'Close' : 'Cancel'}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={mutation.isPending || mutation.isError}
            onClick={() => {
              mutation.mutate(undefined, {
                onSuccess: () => {
                  setOpen(false);
                  onDeleted();
                },
              });
            }}
          >
            {mutation.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
