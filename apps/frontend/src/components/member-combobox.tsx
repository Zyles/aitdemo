import * as React from 'react';
import type { MemberDto } from '@aitdemo/shared';
import { CheckIcon, ChevronsUpDownIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export const NO_MEMBER_FOUND = 'No member found';

/** `M-002 · Erik Lindqvist (Gold)`: how a chosen member is shown. */
export function memberLabel(member: Pick<MemberDto, 'id' | 'name' | 'tierName'>): string {
  return `${member.id} · ${member.name} (${member.tierName})`;
}

/**
 * Case-insensitive substring match on the item value (member ID) and its keywords (name, tier
 * name), so `M-002`, `erik` and `gold` all find Erik. (cmdk's default fuzzy score would also
 * match scattered letters, which is surprising for IDs.)
 */
export function memberFilter(value: string, search: string, keywords?: string[]): number {
  const needle = search.trim().toLowerCase();
  const haystack = [value, ...(keywords ?? [])].join(' ').toLowerCase();
  return haystack.includes(needle) ? 1 : 0;
}

interface MemberComboboxProps extends Omit<
  React.ComponentProps<'button'>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'children'
> {
  members: readonly MemberDto[];
  /** The chosen member ID; '' for none. */
  value: string;
  onChange: (memberId: string) => void;
  /** Called when the list closes (react-hook-form `field.onBlur`). */
  onBlur?: () => void;
  /** The field's visible label; names the trigger together with the current choice. */
  label: string;
  /** Trigger text when nothing is chosen. */
  placeholder: string;
  /** Adds a first option that clears the choice (value ''), e.g. "All members" for a filter. */
  clearOption?: string;
}

/**
 * shadcn Combobox (Popover + Command) for picking a member. Type to filter on ID, name or tier;
 * arrows move, Enter picks, Escape closes (focus returns to the trigger). Same pattern as the
 * date picker: the trigger is a button (`aria-haspopup="dialog"`) named "<label>: <choice>",
 * the popup holds cmdk's search combobox and listbox. FormControl props (id, aria-invalid,
 * aria-describedby) land on the trigger.
 */
export function MemberCombobox({
  members,
  value,
  onChange,
  onBlur,
  label,
  placeholder,
  clearOption,
  className,
  ...triggerProps
}: MemberComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const selected = members.find((member) => member.id === value);
  const text =
    selected === undefined
      ? value === '' && clearOption !== undefined
        ? clearOption
        : placeholder
      : memberLabel(selected);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) onBlur?.();
  }

  function pick(memberId: string) {
    onChange(memberId);
    handleOpenChange(false);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`${label}: ${text}`}
          className={cn(
            'h-9 w-full justify-between gap-2 px-3 font-normal aria-invalid:border-destructive',
            selected === undefined && clearOption === undefined && 'text-muted-foreground',
            className,
          )}
          {...triggerProps}
        >
          <span className="truncate">{text}</span>
          <ChevronsUpDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 p-0"
        aria-label="Choose a member"
      >
        <Command filter={memberFilter} label="Search members">
          <CommandInput placeholder="Search ID, name or tier…" />
          <CommandList>
            <CommandEmpty>{NO_MEMBER_FOUND}</CommandEmpty>
            <CommandGroup>
              {clearOption === undefined ? null : (
                <CommandItem
                  value={clearOption}
                  onSelect={() => {
                    pick('');
                  }}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(value === '' ? 'opacity-100' : 'opacity-0')}
                  />
                  {clearOption}
                </CommandItem>
              )}
              {members.map((member) => (
                <CommandItem
                  key={member.id}
                  value={member.id}
                  keywords={[member.name, member.tierName]}
                  onSelect={() => {
                    pick(member.id);
                  }}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(member.id === value ? 'opacity-100' : 'opacity-0')}
                  />
                  {memberLabel(member)}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
