'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Pulls new Gmail replies for threads started in REVOX, now and every 2 minutes while the tab is visible. */
export function MailSync() {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;

    async function run() {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/email/sync', { method: 'POST' });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (data?.imported > 0) router.refresh();
      } catch {
        /* network errors are retried on the next tick */
      }
    }

    run();
    const id = setInterval(run, 120_000);
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router]);

  return null;
}
