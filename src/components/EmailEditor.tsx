'use client';

import { useState } from 'react';
import { Send, Save, X, ChevronDown, Trash2 } from 'lucide-react';
import { sendOrSaveEmail, deleteDraft } from '@/lib/actions/email';

type ContactOption = { id: string; name: string; email: string };

/**
 * Shared editor for new messages and replies.
 * Sending always goes through a review step — Revox never sends on its own.
 */
export function EmailEditor({
  mode,
  threadId,
  defaults,
  contacts = [],
  gmailEmail,
  hasDraft = false,
}: {
  mode: 'compose' | 'reply';
  threadId?: string;
  defaults: { to?: string; toName?: string; cc?: string; subject?: string; body?: string };
  contacts?: ContactOption[];
  /** Connected mailbox address, or null when Gmail is not connected. */
  gmailEmail: string | null;
  hasDraft?: boolean;
}) {
  const [to, setTo] = useState(defaults.to || '');
  const [toName, setToName] = useState(defaults.toName || '');
  const [cc, setCc] = useState(defaults.cc || '');
  const [showCc, setShowCc] = useState(!!defaults.cc);
  const [subject, setSubject] = useState(defaults.subject || '');
  const [body, setBody] = useState(defaults.body || '');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);

  const isCompose = mode === 'compose';
  const knownContact = contacts.find((c) => c.email.toLowerCase() === to.trim().toLowerCase());
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to.trim());
  const canReview = body.trim().length > 0 && (mode === 'reply' || (looksLikeEmail && subject.trim().length > 0));

  function onPickTo(value: string) {
    setTo(value);
    const c = contacts.find((x) => x.email.toLowerCase() === value.trim().toLowerCase());
    if (c) setToName(c.name);
  }

  return (
    <form action={sendOrSaveEmail} onSubmit={() => setBusy(true)} className="editor">
      {threadId && <input type="hidden" name="thread_id" value={threadId} />}

      <div className="editor-grid">
        <div className="form-field">
          <label>To</label>
          <input
            type="text"
            name="to"
            value={to}
            onChange={(e) => onPickTo(e.target.value)}
            list="contact-emails"
            placeholder="name@company.com"
            autoComplete="off"
            required={isCompose}
          />
          <datalist id="contact-emails">
            {contacts.map((c) => (
              <option key={c.id} value={c.email}>{c.name}</option>
            ))}
          </datalist>
        </div>

        {isCompose && (
          <div className="form-field">
            <label>Recipient name {knownContact ? '(saved contact)' : '(saved as a new contact)'}</label>
            <input
              type="text"
              name="to_name"
              value={toName}
              onChange={(e) => setToName(e.target.value)}
              placeholder="e.g. John Michael"
              maxLength={120}
            />
          </div>
        )}
      </div>

      {!showCc ? (
        <button type="button" className="text-[12.5px] text-navy font-semibold flex items-center gap-1 mt-2" onClick={() => setShowCc(true)}>
          <ChevronDown size={13} /> Add Cc
        </button>
      ) : (
        <div className="form-field mt-3">
          <label>Cc (separate with commas)</label>
          <input type="text" name="cc" value={cc} onChange={(e) => setCc(e.target.value)} placeholder="colleague@company.com" />
        </div>
      )}

      {isCompose && (
        <div className="form-field mt-3">
          <label>Subject</label>
          <input type="text" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} required />
        </div>
      )}

      <div className="form-field mt-3">
        <label>Message</label>
        <textarea
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={isCompose ? 16 : 8}
          placeholder={isCompose ? 'Write your message…' : 'Write a reply…'}
          className="editor-body"
          required
        />
      </div>

      {!gmailEmail && (
        <div className="notice notice-warn mt-3">
          Gmail is not connected, so this message can be saved as a draft but not sent.{' '}
          <a href="/settings?tab=email" className="underline font-semibold">Connect Gmail</a>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2.5 mt-4">
        {hasDraft && threadId && (
          <button type="submit" formAction={deleteDraft} formNoValidate name="id" value={threadId} className="btn btn-danger mr-auto">
            <Trash2 size={14} strokeWidth={1.7} /> Discard draft
          </button>
        )}
        <button type="submit" name="action" value="draft" formNoValidate className="btn" disabled={busy}>
          <Save size={14} strokeWidth={1.7} /> Save draft
        </button>
        <button type="button" className="btn btn-primary" disabled={!canReview || busy} onClick={() => setReview(true)}>
          <Send size={14} strokeWidth={1.7} /> Review &amp; send
        </button>
      </div>

      {review && (
        <div className="modal-backdrop open" onClick={(e) => e.target === e.currentTarget && setReview(false)}>
          <div className="modal-box !max-w-[640px]">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-bold text-lg">Review before sending</h3>
              <button type="button" onClick={() => setReview(false)} className="text-ink-faint" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="review-meta">
              <div><span>From</span>{gmailEmail || 'Gmail not connected'}</div>
              <div><span>To</span>{to || 'Recipient from this conversation'}{toName ? ` (${toName})` : ''}</div>
              {cc && <div><span>Cc</span>{cc}</div>}
              {isCompose && <div><span>Subject</span>{subject}</div>}
            </div>
            <div className="review-body">{body}</div>
            {isCompose && !knownContact && looksLikeEmail && (
              <div className="notice notice-info mt-3">
                {to.trim()} is not in your contacts yet — they will be added automatically with their name and email.
              </div>
            )}
            <div className="flex justify-end gap-2.5 mt-4">
              <button type="button" className="btn" onClick={() => setReview(false)}>Keep editing</button>
              <button type="submit" name="action" value="send" className="btn btn-primary" disabled={busy || !gmailEmail}>
                <Send size={14} strokeWidth={1.7} /> {busy ? 'Sending…' : 'Confirm & send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
