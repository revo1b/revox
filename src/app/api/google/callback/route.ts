import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { encryptSecret } from '@/lib/crypto';
import { appUrl, exchangeCode, fetchGoogleEmail } from '@/lib/google/gmail';

export const dynamic = 'force-dynamic';

function back(path: string, message?: { error?: string; ok?: string }) {
  const base = appUrl() || 'http://localhost:3000';
  const url = new URL(`${base}${path}`);
  if (message?.error) url.searchParams.set('error', message.error);
  if (message?.ok) url.searchParams.set('ok', message.ok);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: 'rx_oauth_state', path: '/api/google' });
  return res;
}

/** Finishes the Google OAuth flow: verifies state, stores the encrypted refresh token. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return back('/login');

  const params = request.nextUrl.searchParams;
  const expected = request.cookies.get('rx_oauth_state')?.value;
  const state = params.get('state');

  if (params.get('error')) return back('/settings?tab=email', { error: 'Google sign-in was cancelled or denied.' });
  if (!expected || !state || state !== expected) {
    return back('/settings?tab=email', { error: 'Security check failed (state mismatch). Please try connecting again.' });
  }

  const code = params.get('code');
  if (!code) return back('/settings?tab=email', { error: 'Google did not return an authorisation code.' });

  try {
    const tokens = await exchangeCode(code);
    if (!tokens.refresh_token) {
      return back('/settings?tab=email', {
        error: 'Google did not issue a refresh token. Remove Revox at myaccount.google.com/permissions and connect again.',
      });
    }
    const granted = (tokens.scope || '').split(' ');
    if (!granted.some((s) => s.endsWith('/gmail.send')) || !granted.some((s) => s.endsWith('/gmail.readonly'))) {
      return back('/settings?tab=email', { error: 'Both "send" and "read" Gmail permissions are required. Please connect again and tick every box.' });
    }

    const profile = await fetchGoogleEmail(tokens.access_token);
    const admin = createAdminClient();
    const { error } = await admin.from('email_accounts').upsert(
      {
        user_id: user.id,
        provider: 'gmail',
        email: profile.email,
        display_name: profile.name,
        refresh_token_enc: encryptSecret(tokens.refresh_token),
        scopes: tokens.scope ?? null,
        status: 'active',
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,email' }
    );
    if (error) throw new Error('Could not save the mailbox connection.');

    await supabase.from('audit_logs').insert({ action: 'Connected Gmail', details: profile.email });
    return back('/settings?tab=email', { ok: `Connected ${profile.email}` });
  } catch (err: any) {
    return back('/settings?tab=email', { error: String(err?.message || 'Could not connect Gmail.').slice(0, 200) });
  }
}
