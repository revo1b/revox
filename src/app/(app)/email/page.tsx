import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaceContext, scope } from '@/lib/workspace';
import { timeAgo, formatDateTime, money } from '@/lib/utils';
import { BackButton } from '@/components/BackButton';
import { EmailEditor } from '@/components/EmailEditor';
import { syncNow, setThreadState } from '@/lib/actions/email';
import { isUuid } from '@/lib/validate';
import {
  Mail, MailOpen, Clock, Send, FileText, Plus, Star, Archive, RefreshCw, Sparkles, Inbox, ArrowLeft, AlertTriangle, Search,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

const FOLDERS = [
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'unread', label: 'Unread', icon: MailOpen },
  { key: 'important', label: 'Important', icon: Star },
  { key: 'waiting', label: 'Waiting for reply', icon: Clock },
  { key: 'sent', label: 'Sent', icon: Send },
  { key: 'drafts', label: 'Drafts', icon: FileText },
  { key: 'archive', label: 'Archive', icon: Archive },
] as const;

type SP = { folder?: string; t?: string; q?: string; sent?: string; saved?: string; synced?: string; error?: string };

export default async function EmailPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const folder = FOLDERS.some((f) => f.key === sp.folder) ? (sp.folder as string) : 'inbox';
  const selectedId = isUuid(sp.t) ? (sp.t as string) : null;
  const q = (sp.q || '').replace(/[%,()\\]/g, ' ').trim().slice(0, 80);

  const supabase = await createClient();
  const ws = await getWorkspaceContext();
  const { data: { user } } = await supabase.auth.getUser();

  const base = () => scope(supabase.from('email_threads'), ws);
  const countOf = async (apply: (qb: any) => any) => {
    const { count } = await apply(scope(supabase.from('email_threads').select('id', { count: 'exact', head: true }), ws));
    return count ?? 0;
  };

  let list = scope(
    supabase
      .from('email_threads')
      .select('id, subject, folder, is_unread, is_important, last_message_at, last_direction, waiting_since, contacts(name, email), companies(name), emails(body, sent_at, is_draft)')
      .order('last_message_at', { ascending: false })
      .limit(200),
    ws,
  );
  if (folder === 'unread') list = list.eq('is_unread', true).not('folder', 'in', '(archive,drafts)');
  else if (folder === 'important') list = list.eq('is_important', true);
  else if (folder === 'waiting') list = list.not('waiting_since', 'is', null);
  else if (folder === 'sent') list = list.eq('folder', 'sent');
  else if (folder === 'drafts') list = list.eq('folder', 'drafts');
  else if (folder === 'archive') list = list.eq('folder', 'archive');
  else list = list.in('folder', ['inbox']);
  if (q) list = list.ilike('subject', `%${q}%`);

  const [{ data: threads }, unreadCount, waitingCount, draftCount, { data: account }] = await Promise.all([
    list,
    countOf((qb) => qb.eq('is_unread', true).not('folder', 'in', '(archive,drafts)')),
    countOf((qb) => qb.not('waiting_since', 'is', null)),
    countOf((qb) => qb.eq('folder', 'drafts')),
    user ? supabase.from('email_accounts').select('email, status, last_sync_at').eq('user_id', user.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const counts: Record<string, number> = { unread: unreadCount, waiting: waitingCount, drafts: draftCount };

  // ---- Selected conversation
  let thread: any = null;
  let messages: any[] = [];
  let draft: any = null;
  if (selectedId) {
    const { data } = await base()
      .select('*, contacts(id, name, email, position), companies(id, name), opportunities(id, title, value, stage)')
      .eq('id', selectedId)
      .maybeSingle();
    thread = data;
    if (thread) {
      const { data: msgs } = await supabase.from('emails').select('*').eq('thread_id', selectedId).order('sent_at');
      messages = (msgs ?? []).filter((m: any) => !m.is_draft);
      draft = (msgs ?? []).find((m: any) => m.is_draft) ?? null;
      if (thread.is_unread) await supabase.from('email_threads').update({ is_unread: false }).eq('id', selectedId);
    }
  }

  const lastInbound = [...messages].reverse().find((m) => m.direction === 'inbound' && m.sender_email);
  const replyTo = lastInbound?.sender_email || thread?.contacts?.email || '';
  const mailbox = account as { email: string; status: string; last_sync_at: string | null } | null;
  const gmailEmail = mailbox && mailbox.status !== 'needs_reauth' ? mailbox.email : null;
  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | undefined> = { folder, q: q || undefined, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/email?${p.toString()}`;
  };

  return (
    <div className="page page-fill">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="flex items-center gap-3 min-w-0">
          <BackButton fallback="/" label="Command Center" />
          <div className="min-w-0">
            <div className="page-title !mb-0">Email{ws.active && <span className="ws-chip">{ws.active.name}</span>}</div>
            <div className="page-subtitle !mb-0">
              {mailbox ? (mailbox.status === 'needs_reauth' ? 'Gmail needs to be reconnected' : `Connected: ${mailbox.email}`) : 'Gmail is not connected'}
            </div>
          </div>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <form action="/email" className="search-box !flex">
            <Search size={14} strokeWidth={1.7} />
            <input type="text" name="q" defaultValue={q} placeholder="Search subjects…" />
            <input type="hidden" name="folder" value={folder} />
          </form>
          {mailbox && mailbox.status !== 'needs_reauth' && (
            <form action={syncNow}><button className="btn" type="submit"><RefreshCw size={14} strokeWidth={1.7} /> Sync now</button></form>
          )}
          <Link className="btn btn-primary" href="/email/compose"><Plus size={14} strokeWidth={1.7} /> Compose</Link>
        </div>
      </div>

      {(sp.sent || sp.saved || sp.synced || sp.error || !mailbox || mailbox?.status === 'needs_reauth') && (
        <div className="mb-3 space-y-2">
          {sp.sent && <div className="notice notice-ok">Email sent. Replies will appear here automatically.</div>}
          {sp.saved && <div className="notice notice-ok">Draft saved.</div>}
          {sp.synced && <div className="notice notice-ok">Sync complete — {sp.synced === '0' ? 'no new replies' : `${sp.synced} new message(s) imported`}.</div>}
          {sp.error && <div className="notice notice-err">{sp.error.slice(0, 300)}</div>}
          {(!mailbox || mailbox?.status === 'needs_reauth') && (
            <div className="notice notice-warn">
              {mailbox?.status === 'needs_reauth' ? 'Your Gmail connection expired.' : 'Connect Gmail to send email and receive replies inside Revox.'}{' '}
              <Link href="/settings?tab=email" className="underline font-semibold">Open email settings</Link>
            </div>
          )}
        </div>
      )}

      <div className={`email-shell ${thread ? 'has-selection' : ''}`}>
        {/* Folders */}
        <nav className="email-folders" aria-label="Mail folders">
          {FOLDERS.map((f) => {
            const Icon = f.icon;
            return (
              <Link key={f.key} href={`/email?folder=${f.key}`} className={`nav-item ${folder === f.key ? 'active' : ''}`}>
                <Icon size={16} strokeWidth={1.7} /> {f.label}
                {counts[f.key] ? <span className="folder-count">{counts[f.key]}</span> : null}
              </Link>
            );
          })}
        </nav>

        {/* Conversation list */}
        <section className="email-list" aria-label="Conversations">
          {!threads?.length && (
            <div className="empty-state"><div className="title">{q ? 'No matches' : 'Nothing here'}</div>{q ? 'Try a different search.' : 'This folder is empty.'}</div>
          )}
          {threads?.map((t: any) => {
            const msgs = [...(t.emails ?? [])].filter((m: any) => (folder === 'drafts' ? true : !m.is_draft)).sort((a: any, b: any) => (a.sent_at < b.sent_at ? 1 : -1));
            const preview = (msgs[0]?.body || '').replace(/\s+/g, ' ').slice(0, 110);
            const who = t.contacts?.name || t.contacts?.email || t.companies?.name || 'Unknown';
            return (
              <Link key={t.id} href={href({ t: t.id })} className={`email-list-item ${t.is_unread ? 'unread' : ''} ${t.id === selectedId ? 'selected' : ''}`}>
                <div className="row1">
                  <span className="truncate">{t.last_direction === 'outbound' && folder !== 'inbox' ? `To: ${who}` : who}</span>
                  <span className="time">{timeAgo(t.last_message_at)}</span>
                </div>
                <div className="subject">{t.subject || '(no subject)'}{t.is_important ? ' ★' : ''}</div>
                <div className="preview">{preview}</div>
              </Link>
            );
          })}
        </section>

        {/* Reading pane */}
        <article className="email-read">
          {!thread && (
            <div className="empty-state hidden md:block">
              <Mail size={28} strokeWidth={1.4} className="mx-auto mb-2 text-ink-faint" />
              <div className="title">Select a conversation</div>
              Replies to emails you send from Revox appear in your Inbox automatically.
            </div>
          )}

          {thread && (
            <div className="detail-grid">
              <div className="min-w-0">
                <div className="md:hidden mb-3">
                  <Link href={href({ t: undefined })} className="back-btn"><ArrowLeft size={15} strokeWidth={1.8} /><span>Back to {FOLDERS.find((f) => f.key === folder)?.label}</span></Link>
                </div>
                <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
                  <div className="min-w-0">
                    <h2 className="text-[19px] font-bold leading-snug">{thread.subject || '(no subject)'}</h2>
                    <div className="text-[13px] text-ink-soft mt-0.5">
                      {thread.contacts?.name || thread.contacts?.email || 'Unknown contact'}{thread.companies?.name ? ` · ${thread.companies.name}` : ''}
                    </div>
                  </div>
                  <form action={setThreadState} className="flex gap-1.5">
                    <input type="hidden" name="id" value={thread.id} />
                    <button className="btn btn-sm" name="op" value={thread.is_important ? 'unimportant' : 'important'}><Star size={13} strokeWidth={1.7} /> {thread.is_important ? 'Unstar' : 'Star'}</button>
                    <button className="btn btn-sm" name="op" value="unread"><Mail size={13} strokeWidth={1.7} /> Mark unread</button>
                    <button className="btn btn-sm" name="op" value={thread.folder === 'archive' ? 'unarchive' : 'archive'}><Archive size={13} strokeWidth={1.7} /> {thread.folder === 'archive' ? 'Unarchive' : 'Archive'}</button>
                  </form>
                </div>

                {thread.waiting_since && (
                  <div className="notice notice-info mb-3 flex items-center gap-2"><Clock size={14} /> Waiting for a reply since {formatDateTime(thread.waiting_since)}</div>
                )}

                {messages.length === 0 && <div className="empty-state">No sent messages in this conversation yet.</div>}
                {messages.map((m: any) => (
                  <div key={m.id} className={`message-bubble ${m.direction === 'outbound' ? 'outbound' : ''}`}>
                    <div className="m-head">
                      <b>{m.sender_name || m.sender_email || (m.direction === 'outbound' ? 'Me' : 'Unknown')}
                        {m.sender_email && <span className="font-normal text-ink-faint"> &lt;{m.sender_email}&gt;</span>}
                      </b>
                      <span>{formatDateTime(m.sent_at)}</span>
                    </div>
                    {m.direction === 'outbound' && m.to_email && <div className="text-xs text-ink-faint mb-1.5">To: {m.to_email}{m.cc ? ` · Cc: ${m.cc}` : ''}</div>}
                    <div className="whitespace-pre-wrap">{m.body}</div>
                    {m.delivery_status === 'failed' && <div className="notice notice-err mt-2 flex items-center gap-2"><AlertTriangle size={13} /> Not delivered{m.error ? `: ${String(m.error).slice(0, 200)}` : ''}</div>}
                  </div>
                ))}

                <div className="section-label mt-5">AI email tools</div>
                <div className="flex gap-2 flex-wrap mb-4">
                  <Link className="btn btn-sm" href={`/ai?new=1&q=${encodeURIComponent('Summarize the email thread: ' + (thread.subject || ''))}`}><Sparkles size={14} strokeWidth={1.7} /> Summarize</Link>
                  <Link className="btn btn-sm" href={`/ai?new=1&q=${encodeURIComponent('Draft a professional reply for the email thread: ' + (thread.subject || ''))}`}>Draft reply</Link>
                  <Link className="btn btn-sm" href={`/ai?new=1&q=${encodeURIComponent('Extract action items from the email thread: ' + (thread.subject || ''))}`}>Extract actions</Link>
                  <Link className="btn btn-sm" href={`/ai?new=1&q=${encodeURIComponent('Is there a sales opportunity in the thread: ' + (thread.subject || ''))}`}>Identify opportunity</Link>
                </div>

                <div className="panel p-4">
                  <div className="font-bold text-[14px] mb-2">Reply</div>
                  <EmailEditor
                    key={`${thread.id}:${draft?.id ?? 'new'}`}
                    mode="reply"
                    threadId={thread.id}
                    defaults={{ to: replyTo, cc: draft?.cc || '', body: draft?.body || '' }}
                    gmailEmail={gmailEmail}
                    hasDraft={!!draft}
                  />
                </div>
              </div>

              <aside className="panel p-4">
                <SideBlock label="Contact">
                  {thread.contacts ? (
                    <>
                      <Link href={`/contacts/${thread.contacts.id}`} className="font-semibold text-[13.5px] text-navy">{thread.contacts.name}</Link>
                      <div className="text-xs text-ink-faint">{thread.contacts.email}</div>
                      {thread.contacts.position && <div className="text-xs text-ink-faint">{thread.contacts.position}</div>}
                    </>
                  ) : <div className="text-[13px] text-ink-faint">Not linked yet</div>}
                </SideBlock>
                {thread.companies?.name && (
                  <SideBlock label="Company"><Link href={`/companies/${thread.companies.id}`} className="font-semibold text-[13.5px] text-navy">{thread.companies.name}</Link></SideBlock>
                )}
                {thread.opportunities?.title && (
                  <SideBlock label="Opportunity">
                    <Link href={`/opportunities/${thread.opportunities.id}`} className="font-semibold text-[13.5px] text-navy">{thread.opportunities.title}</Link>
                    <div className="text-[13px] text-teal font-bold mt-1">{money(thread.opportunities.value)}</div>
                    <span className={`pill pill-${thread.opportunities.stage} mt-1.5 inline-block`}>{thread.opportunities.stage}</span>
                  </SideBlock>
                )}
                <SideBlock label="AI insights" last>
                  <div className="text-[13px]"><b>Intent:</b> {thread.ai_intent || '—'}</div>
                  <div className="text-[13px] mt-1"><b>Priority:</b> {thread.ai_priority}</div>
                  <div className="text-[13px] mt-1"><b>Sentiment:</b> {thread.ai_sentiment || '—'}</div>
                  {thread.ai_recommended_action && <div className="text-[13px] mt-2 pt-2 border-t border-border"><b>Recommended:</b> {thread.ai_recommended_action}</div>}
                </SideBlock>
              </aside>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}

function SideBlock({ label, children, last }: { label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`py-3.5 ${last ? '' : 'border-b border-border'}`}>
      <div className="text-[10.5px] uppercase text-ink-faint font-bold tracking-wide mb-1.5">{label}</div>
      {children}
    </div>
  );
}
