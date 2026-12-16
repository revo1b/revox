import { createAdminClient } from '@/lib/supabase/admin';
import { getAccessToken } from '@/lib/email/account';
import { ensureContact } from '@/lib/email/contacts';
import { getParsedMessage, listMessageRefs } from '@/lib/google/gmail';
import { parseAddressList } from '@/lib/validate';

type Account = { id: string; user_id: string; email: string; refresh_token_enc: string; last_sync_at: string | null };

const FIRST_SYNC_DAYS = 30;
const OVERLAP_MS = 10 * 60 * 1000;
const MAX_NEW_MESSAGES = 60;

/**
 * Pulls new Gmail messages that belong to conversations started in Revox and
 * stores them, so replies appear inside Revox.
 *
 * Only threads that Revox sent into are imported — Revox does not copy your
 * whole inbox. Runs with the service-role client (the cron job has no user session).
 */
export async function syncAccount(account: Account): Promise<{ imported: number; contactsCreated: number }> {
  const admin = createAdminClient();
  const started = new Date();
  let imported = 0;
  let contactsCreated = 0;

  try {
    const accessToken = await getAccessToken(account);

    const since = account.last_sync_at
      ? new Date(new Date(account.last_sync_at).getTime() - OVERLAP_MS)
      : new Date(Date.now() - FIRST_SYNC_DAYS * 86400000);
    const query = `after:${Math.floor(since.getTime() / 1000)} -in:chats`;
    const refs = await listMessageRefs(accessToken, query, 100);

    if (refs.length) {
      const gmailThreadIds = Array.from(new Set(refs.map((r) => r.threadId)));
      const { data: threads } = await admin
        .from('email_threads')
        .select('id, subject, contact_id, company_id, opportunity_id, workspace_id, gmail_thread_id, folder')
        .in('gmail_thread_id', gmailThreadIds);
      const threadByGmail = new Map<string, any>((threads ?? []).map((t: any) => [t.gmail_thread_id, t]));

      const known = refs.filter((r) => threadByGmail.has(r.threadId));
      const ids = known.map((r) => r.id);
      const { data: have } = ids.length
        ? await admin.from('emails').select('gmail_message_id').in('gmail_message_id', ids)
        : { data: [] as any[] };
      const haveSet = new Set((have ?? []).map((h: any) => h.gmail_message_id));
      const fresh = known.filter((r) => !haveSet.has(r.id)).slice(0, MAX_NEW_MESSAGES);

      for (const ref of fresh) {
        const thread = threadByGmail.get(ref.threadId);
        const msg = await getParsedMessage(accessToken, ref.id);
        const mine = msg.fromEmail === account.email.toLowerCase();
        const direction = mine ? 'outbound' : 'inbound';

        let contactId: string | null = thread.contact_id;
        if (!mine) {
          const c = await ensureContact(admin, {
            email: msg.fromEmail,
            name: msg.fromName,
            workspaceId: thread.workspace_id,
          });
          if (c.created) contactsCreated++;
          // Keep the thread attached to the original contact; link it if it had none.
          if (!contactId) contactId = c.id;
        }

        const { error: insertError } = await admin.from('emails').insert({
          thread_id: thread.id,
          direction,
          sender_name: mine ? null : msg.fromName || msg.fromEmail,
          sender_email: msg.fromEmail,
          to_email: msg.to.slice(0, 500),
          cc: msg.cc.slice(0, 500) || null,
          subject: msg.subject.slice(0, 500),
          body: msg.body,
          is_draft: false,
          sent_at: msg.internalDate.toISOString(),
          gmail_message_id: msg.id,
          rfc_message_id: msg.rfcMessageId,
          delivery_status: mine ? 'sent' : 'received',
        });
        // Unique index on gmail_message_id makes a concurrent double-sync harmless.
        if (insertError) continue;
        imported++;

        const update: Record<string, any> = {
          last_message_at: msg.internalDate.toISOString(),
          last_direction: direction,
          contact_id: contactId,
        };
        if (!mine) {
          update.is_unread = true;
          update.folder = 'inbox';
          update.waiting_since = null;
          update.ai_intent = null;
        } else {
          update.folder = 'sent';
          update.waiting_since = msg.internalDate.toISOString();
        }
        await admin.from('email_threads').update(update).eq('id', thread.id);

        if (!mine) {
          const who = msg.fromName || msg.fromEmail;
          await admin.from('activities').insert({
            contact_id: contactId,
            company_id: thread.company_id,
            opportunity_id: thread.opportunity_id,
            type: 'email',
            description: `Reply received from ${who} — ${thread.subject}`,
          });
          await admin.from('notifications').insert({
            type: 'email_reply',
            message: `${who} replied: ${thread.subject}`,
            link: `/email?folder=inbox&t=${thread.id}`,
          });
          if (contactId) {
            await admin.from('contacts').update({ last_activity_at: new Date().toISOString() }).eq('id', contactId);
          }
          if (thread.opportunity_id) {
            await admin.from('opportunities').update({ last_activity_at: new Date().toISOString() }).eq('id', thread.opportunity_id);
          }
        }
      }
    }

    await admin
      .from('email_accounts')
      .update({ last_sync_at: started.toISOString(), last_error: null, status: 'active', updated_at: new Date().toISOString() })
      .eq('id', account.id);
  } catch (err: any) {
    await admin
      .from('email_accounts')
      .update({ last_error: String(err?.message || 'Sync failed').slice(0, 300), updated_at: new Date().toISOString() })
      .eq('id', account.id);
    throw err;
  }

  return { imported, contactsCreated };
}

/** Parses the To header of an imported message into the first recipient (display helper). */
export function firstRecipient(to: string) {
  return parseAddressList(to, 1)[0] ?? null;
}
