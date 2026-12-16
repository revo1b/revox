import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { hasMailConfig } from '@/lib/supabase/admin';
import { getAccountForUser } from '@/lib/email/account';
import { syncAccount } from '@/lib/email/sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Called by the app while it is open (every couple of minutes) and by "Sync now". */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!hasMailConfig()) return NextResponse.json({ imported: 0, connected: false });

  try {
    const account = await getAccountForUser(user.id);
    if (!account || account.status !== 'active') return NextResponse.json({ imported: 0, connected: false });

    // Throttle: ignore calls that arrive less than 20 seconds after the last sync.
    if (account.last_sync_at && Date.now() - new Date(account.last_sync_at).getTime() < 20_000) {
      return NextResponse.json({ imported: 0, connected: true, throttled: true });
    }

    const result = await syncAccount(account);
    return NextResponse.json({ ...result, connected: true });
  } catch (err: any) {
    return NextResponse.json({ error: String(err?.message || 'Sync failed').slice(0, 200), connected: true }, { status: 502 });
  }
}
