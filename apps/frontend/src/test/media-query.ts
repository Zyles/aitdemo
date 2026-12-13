import { DARK_MEDIA_QUERY } from '@/lib/theme';

/*
 * jsdom has no matchMedia. This stand-in answers every query with "no match" except
 * `prefers-color-scheme: dark`, which tests can flip with setSystemPrefersDark (it also fires
 * `change` on the lists created so far, like a browser does when the OS theme changes).
 */
let systemDark = false;
const darkLists = new Set<FakeMediaQueryList>();

class FakeMediaQueryList extends EventTarget implements MediaQueryList {
  onchange: MediaQueryList['onchange'] = null;
  readonly media: string;

  constructor(media: string) {
    super();
    this.media = media;
  }

  get matches(): boolean {
    return this.media === DARK_MEDIA_QUERY && systemDark;
  }

  addListener(): void {}

  removeListener(): void {}
}

export function matchMediaStub(query: string): MediaQueryList {
  const list = new FakeMediaQueryList(query);
  if (query === DARK_MEDIA_QUERY) darkLists.add(list);
  return list;
}

export function setSystemPrefersDark(dark: boolean): void {
  systemDark = dark;
  for (const list of darkLists) {
    list.dispatchEvent(new Event('change'));
  }
}

export function resetMediaQueries(): void {
  systemDark = false;
  darkLists.clear();
}
