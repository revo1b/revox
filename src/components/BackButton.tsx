'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

/**
 * Goes back to where the user came from inside Revox; if they arrived directly
 * (bookmark, new tab) it goes to the section's own page instead.
 */
export function BackButton({ fallback, label = 'Back' }: { fallback: string; label?: string }) {
  const router = useRouter();

  function onClick() {
    const sameSiteReferrer = typeof document !== 'undefined' && document.referrer.startsWith(window.location.origin);
    if (sameSiteReferrer && window.history.length > 1) router.back();
    else router.push(fallback);
  }

  return (
    <button type="button" onClick={onClick} className="back-btn" aria-label={`Back to ${label}`}>
      <ArrowLeft size={15} strokeWidth={1.8} />
      <span>{label}</span>
    </button>
  );
}
