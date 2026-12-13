import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  clampSidebarWidth,
  readStoredSidebarWidth,
  Sidebar,
  SidebarContent,
  SidebarProvider,
  SidebarRail,
  SIDEBAR_WIDTH_STORAGE_KEY,
} from '@/components/ui/sidebar';

/** jsdom's root font size is 16px, so 1rem = 16px in these tests. */
function renderSidebar() {
  const result = render(
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarContent>Navigation</SidebarContent>
        <SidebarRail />
      </Sidebar>
    </SidebarProvider>,
  );
  return { ...result, user: userEvent.setup() };
}

function rail(): HTMLElement {
  return screen.getByRole('separator', { name: 'Resize navigation' });
}

function sidebarWidth(): string {
  const wrapper = document.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]');
  return wrapper?.style.getPropertyValue('--sidebar-width') ?? '';
}

function sidebarState(): string | null {
  return document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-state') ?? null;
}

/** Presses the rail at x = 256px (the 16rem edge), moves to `toX`, releases. */
function drag(toX: number, fromX = 256) {
  fireEvent.pointerDown(rail(), { pointerId: 1, button: 0, clientX: fromX });
  fireEvent.pointerMove(rail(), { pointerId: 1, clientX: (fromX + toX) / 2 });
  fireEvent.pointerMove(rail(), { pointerId: 1, clientX: toX });
  fireEvent.pointerUp(rail(), { pointerId: 1, clientX: toX });
  fireEvent.click(rail(), { detail: 1 });
}

const originalWidth = window.innerWidth;

afterEach(() => {
  window.innerWidth = originalWidth;
});

describe('sidebar rail (SPEC 20.1)', () => {
  it('is a focusable vertical separator with the width range, defaulting to 16rem', () => {
    renderSidebar();
    const handle = rail();
    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle.getAttribute('aria-valuemin')).toBe('12');
    expect(handle.getAttribute('aria-valuemax')).toBe('24');
    expect(handle.getAttribute('aria-valuenow')).toBe('16');
    expect(handle.tabIndex).toBe(0);
    expect(sidebarWidth()).toBe('16rem');
  });

  it('resizes by dragging, remembers the width, and the drag does not collapse it', () => {
    renderSidebar();
    drag(320); // +64px = +4rem
    expect(sidebarWidth()).toBe('20rem');
    expect(rail().getAttribute('aria-valuenow')).toBe('20');
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('20');
    expect(sidebarState()).toBe('expanded');
  });

  it('switches width transitions off only while dragging', () => {
    renderSidebar();
    const container = document.querySelector('[data-slot="sidebar-container"]');
    fireEvent.pointerDown(rail(), { pointerId: 1, button: 0, clientX: 256 });
    fireEvent.pointerMove(rail(), { pointerId: 1, clientX: 300 });
    expect(container?.classList.contains('transition-none')).toBe(true);
    fireEvent.pointerUp(rail(), { pointerId: 1, clientX: 300 });
    expect(container?.classList.contains('transition-none')).toBe(false);
  });

  it('keeps the width between 12rem and 24rem', () => {
    renderSidebar();
    drag(900);
    expect(sidebarWidth()).toBe('24rem');
    drag(0, 384);
    expect(sidebarWidth()).toBe('12rem');
  });

  it('ignores pointer jitter below the drag threshold: a click still collapses and expands', async () => {
    const { user } = renderSidebar();
    fireEvent.pointerDown(rail(), { pointerId: 1, button: 0, clientX: 256 });
    fireEvent.pointerMove(rail(), { pointerId: 1, clientX: 257 });
    fireEvent.pointerUp(rail(), { pointerId: 1, clientX: 257 });
    expect(sidebarWidth()).toBe('16rem');

    await user.click(rail());
    expect(sidebarState()).toBe('collapsed');
    expect(rail().getAttribute('aria-valuetext')).toBe('Collapsed');
    await user.click(rail());
    expect(sidebarState()).toBe('expanded');
  });

  it('opens a collapsed sidebar when it is dragged', async () => {
    const { user } = renderSidebar();
    await user.click(rail());
    expect(sidebarState()).toBe('collapsed');
    // From the 3.25rem icon rail (52px) to 292px: 52 + 240 = 292px = 18.25rem.
    drag(292, 52);
    expect(sidebarState()).toBe('expanded');
    expect(sidebarWidth()).toBe('18.25rem');
  });

  it('resets to 16rem on double-click (and stays open)', async () => {
    const { user } = renderSidebar();
    drag(400);
    expect(sidebarWidth()).toBe('24rem');
    await user.dblClick(rail());
    expect(sidebarWidth()).toBe('16rem');
    expect(sidebarState()).toBe('expanded');
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('16');
  });

  it('resizes with the arrow keys, Home and End, and collapses with Enter', async () => {
    const { user } = renderSidebar();
    rail().focus();
    await user.keyboard('{ArrowRight}');
    expect(rail().getAttribute('aria-valuenow')).toBe('17');
    await user.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(rail().getAttribute('aria-valuenow')).toBe('13');
    await user.keyboard('{End}');
    expect(sidebarWidth()).toBe('24rem');
    await user.keyboard('{Home}');
    expect(sidebarWidth()).toBe('12rem');
    await user.keyboard('{Enter}');
    expect(sidebarState()).toBe('collapsed');
    await user.keyboard('{ArrowRight}');
    expect(sidebarState()).toBe('expanded');
    expect(sidebarWidth()).toBe('12rem');
  });

  it('starts at the remembered width', () => {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '19.5');
    renderSidebar();
    expect(sidebarWidth()).toBe('19.5rem');
    expect(rail().getAttribute('aria-valuenow')).toBe('19.5');
  });

  it('has no rail on mobile (the sidebar is a sheet there)', () => {
    window.innerWidth = 500;
    renderSidebar();
    expect(screen.queryByRole('separator', { name: 'Resize navigation' })).toBeNull();
  });
});

describe('sidebar width helpers', () => {
  it('clamps to 12..24rem and rounds to a pixel', () => {
    expect(clampSidebarWidth(5)).toBe(12);
    expect(clampSidebarWidth(30)).toBe(24);
    expect(clampSidebarWidth(17.03)).toBe(17);
    expect(clampSidebarWidth(17.5)).toBe(17.5);
  });

  it.each([
    [null, 16],
    ['18', 18],
    ['99', 24],
    ['abc', 16],
    ['', 16],
  ])('reads the stored width %j as %d rem', (stored, expected) => {
    if (stored !== null) window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, stored);
    expect(readStoredSidebarWidth()).toBe(expected);
  });
});
