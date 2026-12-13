import { useEffect, useState } from 'react';

const MOBILE_BREAKPOINT = 768;

/** shadcn/ui hook: true below the `md` breakpoint (the sidebar becomes a sheet). */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < MOBILE_BREAKPOINT);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${String(MOBILE_BREAKPOINT - 1)}px)`);
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    query.addEventListener('change', onChange);
    onChange();
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);

  return isMobile;
}
