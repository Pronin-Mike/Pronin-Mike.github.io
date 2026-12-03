import { useEffect, useState } from 'react';
/** Refresh time-derived recipe data at midnight and meal boundaries, and after sleep. */
export function useRecipeClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const current = new Date();
    const next = new Date(current);
    next.setHours(24, 0, 0, 0);
    for (const hour of [5, 11, 16, 23]) {
      const candidate = new Date(current);
      candidate.setHours(hour, 0, 0, 0);
      if (candidate > current && candidate < next)
        next.setTime(candidate.getTime());
    }
    const timer = window.setTimeout(
      () => setNow(new Date()),
      Math.max(1, next.getTime() - current.getTime())
    );
    const refresh = () => setNow(new Date());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [now]);
  return now;
}
