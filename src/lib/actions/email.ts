'use server';

import { createClient } from '@/lib/supabase/server';
import { hasMailConfig } from '@/lib/supabase/admin';
import { getAccountForUser, getAccessToken } from '@/lib/email/account';
import { ensureContact } from '@/lib/email/contacts';
import { syncAccount } from '@/lib/email/sync';
import { buildMime, getRfcMessageId, sendRaw } from '@/lib/google/gmail';
import { displayNameOf, getUserProfile } from '@/lib/profile';
import { getWorkspaceContext } from '@/lib/workspace';
import { clean, cleanText, isUuid, oneOf, parseAddressList } from '@/lib/validate';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

/**
 * Revox never sends an email on its own. This action runs only when the owner
 * explicitly presses "Send" (after the review step) — or saves a draft.
 */

function go(path: string, params: Record<string, string> = {}): never {
  const u = new URL(path, 'http://x');
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v.slice(0, 220));
  redirect(`${u.pathname}${u.search}`);
}

export async function sendOrSaveEmail(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const mode = clean(formData.get('action'), 10) === 'send' ? 'send' : 'draft';
  const threadIn = clean(formData.get('thread_id'), 40);
  const body = cleanText(formData.get('body'), 100_000);
  const subjectIn = clean(formData.get('subject'), 300);
  const toRaw = clean(formData.get('to'), 600);
  const toNameIn = clean(formData.get('to_name'), 120);
  const ccRaw = clean(formData.get('cc'), 1000);
  const returnTo = threadIn && isUuid(threadIn) ? `/email?t=${threadIn}` : '/email/compose';

  if (!body) go(returnTo, { error: 'The message is empty.' });

  // ---- Existing thread (reply) or new conversation
  let thread: any = null;
  if (isUuid(threadIn)) {
    const { data } = await supabase
      .from('email_threads')
      .select('*, contacts(id, name, email, company_id)')
      .eq('id', threadIn)
      .maybeSingle();
    thread = data;
    if (!thread) go('/email', { error: 'That conversation no longer exists.' });
  }

  // ---- Recipients
  let toList = parseAddressList(toRaw, 5);
  if (toNameIn && toList.length === 1 && !toList[0].name) toList[0].name = toNameIn;
  if (!toList.length && thread) {
    const { data: msgs } = await supabase
      .from('emails')
      .select('direction, sender_email, sender_name, to_email')
      .eq('thread_id', thread.id)
      .order('sent_at', { ascending: false })
      .limit(10);
    const lastInbound = (msgs ?? []).find((m: any) => m.direction === 'inbound' && m.sender_email);
    if (lastInbound) toList = [{ email: String(lastInbound.sender_email).toLowerCase(), name: lastInbound.sender_name || '' }];
    else if (thread.contacts?.email) toList = [{ email: String(thread.contacts.email).toLowerCase(), name: thread.contacts.name || '' }];
    else {
      const lastOut = (msgs ?? []).find((m: any) => m.to_email);
      if (lastOut) toList = parseAddressList(String(lastOut.to_email), 5);
    }
  }
  const ccList = parseAddressList(ccRaw, 10).filter((c) => !toList.some((t) => t.email === c.email));

  if (mode === 'send' && !toList.length) go(returnTo, { error: 'Enter a valid recipient email address.' });
  if (!thread && !subjectIn && mode === 'send') go(returnTo, { error: 'Add a subject before sending.' });

  const subject = thread ? thread.subject || subjectIn || '(no subject)' : subjectIn || '(no subject)';
  const ctx = await getWorkspaceContext();
  const profile = await getUserProfile(supabase, user.id);
  const senderName = displayNameOf(user, profile);
  const now = new Date().toISOString();

  // ---- Ensure contacts exist for everyone we write to (name + email recorded automatically)
  let primaryContactId: string | null = thread?.contact_id ?? null;
  let primaryCompanyId: string | null = thread?.company_id ?? thread?.contacts?.company_id ?? null;
  if (mode === 'send') {
    for (const [i, addr] of [...toList, ...ccList].entries()) {
      const c = await ensureContact(supabase, {
        email: addr.email,
        name: addr.name,
        workspaceId: thread?.workspace_id ?? ctx.writeId,
        source: 'email',
      });
      if (i === 0 && !primaryContactId) primaryContactId = c.id;
    }
    if (primaryContactId && !primaryCompanyId) {
      const { data: c } = await supabase.from('contacts').select('company_id').eq('id', primaryContactId).maybeSingle();
      primaryCompanyId = c?.company_id ?? null;
    }
  }

  // ---- Create the conversation if new
  if (!thread) {
    const { data: created, error } = await supabase
      .from('email_threads')
      .insert({
        subject,
        contact_id: primaryContactId,
        company_id: primaryCompanyId,
        workspace_id: ctx.writeId,
        folder: mode === 'send' ? 'sent' : 'drafts',
        is_unread: false,
        last_message_at: now,
        last_direction: 'outbound',
      })
      .select('*')
      .single();
    if (error || !created) go('/email/compose', { error: 'Could not create the conversation. Please try again.' });
    thread = created;
  }
  const threadId: string = thread.id;

  // Replace any earlier draft in this conversation with the new content.
  await supabase.from('emails').delete().eq('thread_id', threadId).eq('is_draft', true);

  const mailRow = {
    thread_id: threadId,
    direction: 'outbound',
    sender_name: senderName,
    sender_email: user.email || '',
    to_email: toList.map((a) => a.email).join(', ') || null,
    to_name: toList[0]?.name || null,
    cc: ccList.map((a) => a.email).join(', ') || null,
    subject,
    body,
    is_draft: mode === 'draft',
    delivery_status: mode === 'draft' ? 'draft' : 'sending',
    sent_at: now,
  };
  const { data: row, error: rowError } = await supabase.from('emails').insert(mailRow).select('id').single();
  if (rowError || !row) go(`/email?t=${threadId}`, { error: 'Could not save the message. Please try again.' });

  if (mode === 'draft') {
    await supabase.from('email_threads').update({ last_message_at: now }).eq('id', threadId);
    await supabase.from('audit_logs').insert({ action: 'Email draft saved', details: subject });
    revalidatePath('/email');
    go('/email', { folder: thread.gmail_thread_id ? thread.folder : 'drafts', t: threadId, saved: '1' });
  }

  // ---- SEND via the connected Gmail account
  let failure: string | null = null;
  try {
    if (!hasMailConfig()) throw new Error('Email is not configured on the server yet. See the README (Gmail setup).');
    const account = await getAccountForUser(user.id);
    if (!account) throw new Error('Connect your Gmail account first (Settings → Email).');
    if (account.status !== 'active') throw new Error('Your Gmail connection expired. Reconnect it in Settings → Email.');

    const accessToken = await getAccessToken(account);

    // Reply headers so the message threads correctly for the recipient.
    let inReplyTo: string | null = null;
    let references: string | null = null;
    if (thread.gmail_thread_id) {
      const { data: prior } = await supabase
        .from('emails')
        .select('rfc_message_id')
        .eq('thread_id', threadId)
        .not('rfc_message_id', 'is', null)
        .order('sent_at', { ascending: false })
        .limit(10);
      const ids = (prior ?? []).map((p: any) => p.rfc_message_id as string).reverse();
      if (ids.length) {
        inReplyTo = ids[ids.length - 1];
        references = ids.join(' ');
      }
    }

    const hasPrior = !!thread.gmail_thread_id;
    const outSubject = hasPrior && !/^re:/i.test(subject) ? `Re: ${subject}` : subject;
    const mime = buildMime({
      fromEmail: account.email,
      fromName: senderName,
      to: toList,
      cc: ccList,
      subject: outSubject,
      body,
      inReplyTo,
      references,
    });
    const sent = await sendRaw(accessToken, mime, thread.gmail_thread_id);
    const rfcId = await getRfcMessageId(accessToken, sent.id);

    await supabase
      .from('emails')
      .update({
        gmail_message_id: sent.id,
        rfc_message_id: rfcId,
        sender_email: account.email,
        delivery_status: 'sent',
        is_draft: false,
        error: null,
      })
      .eq('id', row!.id);

    await supabase
      .from('email_threads')
      .update({
        gmail_thread_id: sent.threadId,
        folder: 'sent',
        last_message_at: now,
        waiting_since: now,
        last_direction: 'outbound',
        is_unread: false,
        contact_id: primaryContactId,
        company_id: primaryCompanyId,
      })
      .eq('id', threadId);

    await supabase.from('activities').insert({
      contact_id: primaryContactId,
      company_id: primaryCompanyId,
      opportunity_id: thread.opportunity_id ?? null,
      type: 'email',
      description: `Email sent — ${subject}`,
    });
    if (primaryContactId) await supabase.from('contacts').update({ last_activity_at: now }).eq('id', primaryContactId);
    if (thread.opportunity_id) await supabase.from('opportunities').update({ last_activity_at: now }).eq('id', thread.opportunity_id);
    await supabase.from('audit_logs').insert({ action: 'Email sent', details: `${subject} → ${toList.map((a) => a.email).join(', ')}` });
  } catch (err: any) {
    failure = String(err?.message || 'The email could not be sent.').slice(0, 200);
  }

  if (failure) {
    // Keep what the owner wrote: store it as a draft with the reason.
    await supabase
      .from('emails')
      .update({ is_draft: true, delivery_status: 'failed', error: failure })
      .eq('id', row!.id);
    if (!thread.gmail_thread_id) await supabase.from('email_threads').update({ folder: 'drafts' }).eq('id', threadId);
    revalidatePath('/email');
    go('/email', { folder: thread.gmail_thread_id ? 'sent' : 'drafts', t: threadId, error: failure });
  }

  revalidatePath('/email');
  revalidatePath('/');
  go('/email', { folder: 'sent', t: threadId, sent: '1' });
}

/** Archive / star / mark unread. */
export async function setThreadState(formData: FormData) {
  const supabase = await createClient();
  const id = clean(formData.get('id'), 40);
  const op = oneOf(clean(formData.get('op'), 20), ['archive', 'unarchive', 'important', 'unimportant', 'unread'] as const, 'archive');
  if (!isUuid(id)) return;

  if (op === 'archive') await supabase.from('email_threads').update({ folder: 'archive' }).eq('id', id);
  if (op === 'unarchive') await supabase.from('email_threads').update({ folder: 'inbox' }).eq('id', id);
  if (op === 'important') await supabase.from('email_threads').update({ is_important: true }).eq('id', id);
  if (op === 'unimportant') await supabase.from('email_threads').update({ is_important: false }).eq('id', id);
  if (op === 'unread') await supabase.from('email_threads').update({ is_unread: true }).eq('id', id);

  revalidatePath('/email');
  revalidatePath('/');
  if (op === 'archive') redirect('/email');
  redirect(`/email?t=${id}`);
}

export async function deleteDraft(formData: FormData) {
  const supabase = await createClient();
  const id = clean(formData.get('id'), 40);
  if (!isUuid(id)) return;
  const { data: thread } = await supabase.from('email_threads').select('id, gmail_thread_id').eq('id', id).maybeSingle();
  if (!thread) return;
  await supabase.from('emails').delete().eq('thread_id', id).eq('is_draft', true);
  if (!thread.gmail_thread_id) await supabase.from('email_threads').delete().eq('id', id);
  revalidatePath('/email');
  redirect('/email?folder=drafts');
}

/** "Sync now" button — fetches replies immediately. */
export async function syncNow() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  if (!hasMailConfig()) go('/email', { error: 'Email is not configured on the server yet.' });

  let message = '';
  let isError = false;
  try {
    const account = await getAccountForUser(user.id);
    if (!account) {
      message = 'Connect your Gmail account first (Settings → Email).';
      isError = true;
    } else {
      const r = await syncAccount(account);
      message = r.imported ? `${r.imported} new message${r.imported === 1 ? '' : 's'} received.` : 'No new replies.';
    }
  } catch (err: any) {
    message = String(err?.message || 'Sync failed').slice(0, 200);
    isError = true;
  }
  revalidatePath('/email');
  go('/email', isError ? { error: message } : { synced: message });
}
