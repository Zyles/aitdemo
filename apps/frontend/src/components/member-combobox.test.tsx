import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { Label } from '@/components/ui/label';
import { MemberCombobox, memberFilter, memberLabel } from '@/components/member-combobox';
import { TransactionsPage } from '@/pages/transactions/TransactionsPage';
import { createMockDb, mockApi } from '@/test/mock-api';
import { renderWithProviders } from '@/test/render';

const MEMBERS = createMockDb().members;

type OnChange = (memberId: string) => void;

function Harness({ onChange, clearOption }: { onChange: OnChange; clearOption?: string }) {
  const [value, setValue] = useState('');
  return (
    <>
      <Label htmlFor="member">Member</Label>
      <MemberCombobox
        id="member"
        label="Member"
        members={MEMBERS}
        value={value}
        placeholder="Select a member"
        {...(clearOption === undefined ? {} : { clearOption })}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    </>
  );
}

function setup(clearOption?: string) {
  const onChange = vi.fn<OnChange>();
  const user = userEvent.setup();
  render(<Harness onChange={onChange} {...(clearOption === undefined ? {} : { clearOption })} />);
  return { user, onChange, trigger: screen.getByRole('button', { name: /^Member: / }) };
}

function visibleOptions(): string[] {
  return screen.queryAllByRole('option').map((option) => option.textContent);
}

describe('MemberCombobox', () => {
  it('is a labelled combobox showing the placeholder, then the chosen member', async () => {
    const { user, trigger, onChange } = setup();
    expect(trigger.textContent).toBe('Select a member');
    expect(trigger.getAttribute('aria-label')).toBe('Member: Select a member');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await user.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(visibleOptions()).toEqual([
      'M-001 · Anna Svensson (Silver)',
      'M-002 · Erik Lindqvist (Gold)',
    ]);
    await user.click(screen.getByRole('option', { name: 'M-002 · Erik Lindqvist (Gold)' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('M-002');
    expect(trigger.textContent).toBe('M-002 · Erik Lindqvist (Gold)');
    expect(trigger.getAttribute('aria-label')).toBe('Member: M-002 · Erik Lindqvist (Gold)');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it.each([
    ['M-002', ['M-002 · Erik Lindqvist (Gold)']],
    ['m-001', ['M-001 · Anna Svensson (Silver)']],
    ['Erik', ['M-002 · Erik Lindqvist (Gold)']],
    ['gold', ['M-002 · Erik Lindqvist (Gold)']],
    ['silver', ['M-001 · Anna Svensson (Silver)']],
    ['M-00', ['M-001 · Anna Svensson (Silver)', 'M-002 · Erik Lindqvist (Gold)']],
  ])('filters on ID, name and tier: %j', async (search, expected) => {
    const { user, trigger } = setup();
    await user.click(trigger);
    await user.type(screen.getByRole('combobox', { name: 'Search members' }), search);
    await waitFor(() => {
      expect(visibleOptions()).toEqual(expected);
    });
  });

  it('shows "No member found" when nothing matches', async () => {
    const { user, trigger } = setup();
    await user.click(trigger);
    await user.type(screen.getByRole('combobox', { name: 'Search members' }), 'zzz');
    expect(await screen.findByText('No member found')).toBeTruthy();
    expect(visibleOptions()).toEqual([]);
  });

  it('works with the keyboard only (type, arrows, Enter, Escape)', async () => {
    const { user, trigger, onChange } = setup();
    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    const search = screen.getByRole('combobox', { name: 'Search members' });
    await waitFor(() => {
      expect(document.activeElement).toBe(search);
    });
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('M-002');
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });

    await user.keyboard('{Enter}');
    await user.keyboard('erik{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('can offer a clearing option such as "All members"', async () => {
    const { user, trigger, onChange } = setup('All members');
    expect(trigger.textContent).toBe('All members');
    await user.click(trigger);
    expect(visibleOptions()[0]).toBe('All members');
    await user.click(screen.getByRole('option', { name: 'M-001 · Anna Svensson (Silver)' }));
    await user.click(trigger);
    await user.click(screen.getByRole('option', { name: 'All members' }));
    expect(onChange.mock.calls).toEqual([['M-001'], ['']]);
    expect(trigger.textContent).toBe('All members');
  });

  it('matches with a plain case-insensitive substring', () => {
    expect(memberFilter('M-002', 'erik', ['Erik Lindqvist', 'Gold'])).toBe(1);
    expect(memberFilter('M-002', 'M2', ['Erik Lindqvist', 'Gold'])).toBe(0);
    expect(memberLabel(MEMBERS[0]!)).toBe('M-001 · Anna Svensson (Silver)');
  });
});

describe('member filter above the transactions table', () => {
  it('reuses the combobox and filters the table', async () => {
    mockApi();
    const { user } = renderWithProviders(<TransactionsPage previewDebounceMs={10} />);
    await screen.findByTestId('transaction-row-TX-005');
    const filter = screen.getByRole('button', { name: /^Filter by member: / });
    expect(filter.textContent).toBe('All members');

    await user.click(filter);
    await user.type(screen.getByRole('combobox', { name: 'Search members' }), 'anna');
    await user.click(screen.getByRole('option', { name: 'M-001 · Anna Svensson (Silver)' }));

    await waitFor(() => {
      expect(screen.queryByTestId('transaction-row-TX-004')).toBeNull();
    });
    const rows = screen.getAllByTestId(/^transaction-row-/);
    expect(rows.every((row) => within(row).queryByText('M-001') !== null)).toBe(true);
  });
});
