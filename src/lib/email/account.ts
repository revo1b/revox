import { createAdminClient } from '@/lib/supabase/admin';
import { decryptSecret } from '@/lib/crypto';
import { refreshAccessToken } from '@/lib/google/gmail';

export type MailAccount = {
  id: string;
  user_id: string;
  email: string;
  display_name: string | null;
  status: 'active' | 'needs_reauth';
  last_sync_at: string | null;
};

/** Loads the connected mailbox for a user (token stays server-side). */
export async function getAccountForUser(userId: string): Promise<(MailAccount & { refresh_token_enc: string }) | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('email_accounts')
    .select('id, user_id, email, display_name, status, last_sync_at, refresh_token_enc')
    .eq('user_id', userId)
    .eq('provider', 'gmail')
    .order('created_at')
    .limit(1)
    .maybeSingle();
  return (data as any) ?? null;
}

/**
 * Exchanges the stored refresh token for a short-lived access token.
 * If Google says the grant is no longer valid, the account is flagged so the
 * UI can ask the owner to reconnect.
 */
export async function getAccessToken(account: { id: string; refresh_token_enc: string }): Promise<string> {
  const admin = createAdminClient();
  try {
    const token = await refreshAccessToken(decryptSecret(account.refresh_token_enc));
    return token;
  } catch (err: any) {
    if (err?.code === 'invalid_grant') {
      await admin
        .from('email_accounts')
        .update({ status: 'needs_reauth', last_error: 'Google access was revoked or expired. Please reconnect.', updated_at: new Date().toISOString() })
        .eq('id', account.id);
      throw new Error('Gmail access expired. Reconnect your Google account in Settings → Email.');
    }
    throw err;
  }
}
