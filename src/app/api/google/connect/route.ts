import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { buildAuthUrl, appUrl } from '@/lib/google/gmail';
import { hasMailConfig } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** Starts the Google OAuth flow for the signed-in owner. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const base = appUrl() || 'http://localhost:3000';

  if (!user) return NextResponse.redirect(`${base}/login`);
  if (!hasMailConfig()) {
    return NextResponse.redirect(`${base}/settings?tab=email&error=${encodeURIComponent('Email is not configured on the server yet. See the README (Gmail setup).')}`);
  }

  const state = randomBytes(24).toString('base64url');
  const res = NextResponse.redirect(buildAuthUrl(state, user.email ?? undefined));
  res.cookies.set('rx_oauth_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/google',
    maxAge: 600,
  });
  return res;
}
