'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { Send, Sparkles, Copy, Check, Mail, Plus } from 'lucide-react';
import { Markdown } from '@/components/Markdown';

const SUGGESTIONS = [
  'What needs my attention today?',
  'Which leads should I follow up with?',
  'Which opportunities are at risk?',
  'Who am I waiting for?',
  "Summarize today's business activity.",
  'Which prospects are most valuable?',
];

export type ChatMessage = { id?: string | null; role: 'user' | 'assistant'; content: string; isDraft?: boolean };

function isDraftText(text: string) {
  return /\*\*Subject:\*\*/i.test(text);
}

export function AiBrainChat({
  initialQuestion,
  initialMessages = [],
  initialConversationId = null,
  scopeLabel,
}: {
  initialQuestion?: string;
  initialMessages?: ChatMessage[];
  initialConversationId?: string | null;
  scopeLabel: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [conversationId, setConversationId] = useState<string | null>(initialConversationId);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const askedInitial = useRef(false);

  async function ask(question: string) {
    if (!question.trim() || loading) return;
    setMessages((m) => [...m, { role: 'user', content: question }]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: question, conversationId }),
      });
      const data = await res.json();
      if (data.conversationId) setConversationId(data.conversationId);
      setMessages((m) => [
        ...m,
        { id: data.messageId, role: 'assistant', content: data.reply || 'Sorry, I could not process that.', isDraft: !!data.isDraft },
      ]);
    } catch {
      setMessages((m) => [...m, { role: 'assistant', content: "Revox couldn't complete this request. Please try again." }]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialQuestion && !askedInitial.current) {
      askedInitial.current = true;
      ask(initialQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  async function copy(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div className="ai-screen">
      <div className="ai-head">
        <div>
          <div className="page-title flex items-center gap-2">
            <Sparkles size={20} strokeWidth={1.7} /> AI Brain
          </div>
          <div className="page-subtitle">Ask Revox anything about your business — answers come from your own CRM, email and tasks. <span className="ws-chip">{scopeLabel}</span></div>
        </div>
        <Link href="/ai?new=1" className="btn btn-sm"><Plus size={14} strokeWidth={1.8} /> New chat</Link>
      </div>

      <div ref={threadRef} className="ai-thread">
        {!messages.length && (
          <div className="ai-empty">
            <div className="empty-state pt-6 pb-0">
              <div className="title text-[17px]">Your business brain is ready.</div>
              Ask about customers, pipeline, emails or priorities — or ask me to draft an email in your own style.
            </div>
            <div className="suggestion-grid max-w-[900px] mx-auto">
              {SUGGESTIONS.map((s) => (
                <div key={s} className="suggestion-chip" onClick={() => ask(s)}>{s}</div>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`ai-row ${m.role === 'user' ? 'user' : ''}`}>
            <div className={`chat-avatar ${m.role === 'user' ? 'me' : 'ai'}`}>{m.role === 'user' ? 'You' : 'R'}</div>
            {m.role === 'user' ? (
              <div className="ai-user-bubble">{m.content}</div>
            ) : (
              <div className="ai-answer">
                <Markdown text={m.content} />
                <div className="ai-actions">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => copy(m.content, i)}>
                    {copied === i ? <Check size={13} strokeWidth={2} /> : <Copy size={13} strokeWidth={1.8} />}
                    {copied === i ? 'Copied' : 'Copy'}
                  </button>
                  {(m.isDraft || isDraftText(m.content)) && m.id && (
                    <Link href={`/email/compose?draft=${m.id}`} className="btn btn-sm btn-primary">
                      <Mail size={13} strokeWidth={1.8} /> Use in email
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="ai-row">
            <div className="chat-avatar ai">R</div>
            <div className="ai-answer text-ink-faint">Thinking…</div>
          </div>
        )}
      </div>

      <div className="ai-input-bar">
        <form
          onSubmit={(e) => { e.preventDefault(); ask(input); }}
          className="flex gap-2.5 bg-surface border border-border-strong rounded-full py-1.5 pl-5 pr-1.5 shadow-sm"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Revox, or say “Draft a follow-up email for …”"
            autoComplete="off"
            maxLength={4000}
            className="flex-1 border-none outline-none bg-transparent text-[14px]"
          />
          <button type="submit" disabled={loading} aria-label="Send" className="bg-navy text-white border-none w-[40px] h-[40px] rounded-full flex items-center justify-center flex-shrink-0 disabled:opacity-60">
            <Send size={16} strokeWidth={1.7} />
          </button>
        </form>
      </div>
    </div>
  );
}
