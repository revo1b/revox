import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient, hasMailConfig } from '@/lib/supabase/admin';
import { syncAccount } from '@/lib/email/sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorised(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization') || '';
  const given = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Background sync so replies are collected even when Revox is closed.
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically.
 */
export async function GET(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!hasMailConfig()) return NextResponse.json({ error: 'Mail is not configured' }, { status: 503 });

  const admin = createAdminClient();
  const { data: accounts } = await admin
    .from('email_accounts')
    .select('id, user_id, email, refresh_token_enc, last_sync_at')
    .eq('status', 'active');

  const results: { email: string; imported?: number; error?: string }[] = [];
  for (const account of accounts ?? []) {
    try {
      const r = await syncAccount(account as any);
      results.push({ email: account.email, imported: r.imported });
    } catch (err: any) {
      results.push({ email: account.email, error: String(err?.message || 'failed').slice(0, 120) });
    }
  }
  return NextResponse.json({ results });
}
