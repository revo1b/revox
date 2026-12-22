import { daysAgo, formatDate, money } from '@/lib/utils';
import { scope, type WorkspaceContext } from '@/lib/workspace';
import { findEntities, loadEmailInstructions } from '@/lib/ai/context';
import { defaultSignature, type UserProfile } from '@/lib/profile';

/**
 * Rule-based assistant that answers from CRM data only — it works with no API
 * key and never invents information. Output is Markdown, rendered as a
 * professional report by the AI Brain screen.
 */

function table(headers: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => String(v ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ');
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`),
  ].join('\n');
}

export function isDraftRequest(question: string): boolean {
  const q = question.toLowerCase();
  return /\b(draft|write|compose|prepare)\b/.test(q) && /\b(email|e-mail|mail|message|reply|follow[- ]?up)\b/.test(q);
}

export async function localAiReply(
  supabase: any,
  ws: WorkspaceContext,
  question: string,
  ctx: { userId: string; profile: UserProfile | null; fallbackName: string }
): Promise<string> {
  const q = question.toLowerCase();

  const [{ data: opps }, { data: tasks }, { data: waiting }] = await Promise.all([
    scope(supabase.from('opportunities').select('*, contacts(name), companies(name)').not('stage', 'in', '("won","lost")').order('value', { ascending: false }), ws),
    scope(supabase.from('tasks').select('*').eq('status', 'open').order('due_date'), ws),
    scope(supabase.from('email_threads').select('*, contacts(name), companies(name)').or('folder.eq.waiting,and(folder.eq.sent,waiting_since.not.is.null)').order('waiting_since'), ws),
  ]);
  const oppsList: any[] = opps ?? [];
  const tasksList: any[] = tasks ?? [];
  const waitingList: any[] = waiting ?? [];
  const who = (o: any) => o.companies?.name || o.contacts?.name || o.title;

  // ------------------------------------------------------------- Email drafts
  if (isDraftRequest(question)) {
    const matched = await findEntities(supabase, ws, question);
    const contact = matched.contacts[0];
    const company = matched.companies[0];
    const settings = await loadEmailInstructions(supabase, ctx.userId);
    const recipient = contact?.name || company?.name;
    if (!recipient) {
      return [
        '## Email draft',
        'I could not tell who this email is for. Name the contact or company (for example: *Draft a follow-up email for John Michael*) and I will prepare it.',
        '',
        '> Tip: with an Anthropic API key configured in Settings → AI, Revox can also write fully custom emails.',
      ].join('\n');
    }
    const first = (contact?.name || '').split(' ')[0];
    const greeting = settings?.greeting_style?.trim()
      ? settings.greeting_style.replace(/\{name\}/gi, first || recipient)
      : `Dear ${first || recipient},`;
    const signoff = settings?.signoff_style?.trim() || 'Kind regards,';
    const signature = (ws.active?.signature || ctx.profile?.signature || '').trim() || defaultSignature(ctx.profile, ctx.fallbackName);
    const opp = oppsList.find((o) => o.contacts?.name === contact?.name || o.companies?.name === company?.name);
    const isFollowUp = /follow/.test(q) || !!opp;
    const subject = opp ? `Follow-up: ${opp.title}` : isFollowUp ? `Following up — ${recipient}` : `Hello from ${ctx.profile?.company_name || ctx.fallbackName}`;
    const bodyLines = [
      greeting,
      '',
      isFollowUp
        ? `I hope you are well. I am following up${opp ? ` on ${opp.title}` : ''} and wanted to check whether you have any questions or need anything further from my side.`
        : `I hope you are well. I am writing to introduce myself${ctx.profile?.company_name ? ` from ${ctx.profile.company_name}` : ''} and to see how I can support you.`,
      '',
      'Please let me know a convenient time to speak this week, and I will be glad to arrange it.',
      '',
      signoff,
      signature,
    ];
    return [
      `**Subject:** ${subject}`,
      '',
      ...bodyLines,
      '',
      '---',
      '*Template draft prepared from your CRM and email instructions. Review and edit it before sending. Add an Anthropic API key (Settings → AI) for fully tailored drafts.*',
    ].join('\n');
  }

  // --------------------------------------------------------------- Attention
  if (q.includes('attention') || q.includes('focus') || q.includes('priorit')) {
    if (!oppsList.length && !tasksList.length && !waitingList.length) {
      return '## All clear\nThere is nothing urgent in your pipeline, tasks or email right now.';
    }
    const out: string[] = [];
    out.push(`**Summary:** ${oppsList.length} open opportunit${oppsList.length === 1 ? 'y' : 'ies'}, ${tasksList.length} open task${tasksList.length === 1 ? '' : 's'} and ${waitingList.length} conversation${waitingList.length === 1 ? '' : 's'} awaiting a reply.`);
    if (oppsList.length) {
      out.push('## Top opportunities');
      out.push(table(['Opportunity', 'Value', 'Stage', 'Last activity'], oppsList.slice(0, 5).map((o) => [who(o), money(o.value), o.stage, `${daysAgo(o.last_activity_at)} days ago`])));
    }
    if (tasksList.length) {
      out.push('## Tasks to do');
      out.push(tasksList.slice(0, 6).map((t) => `- **${t.title}** — ${t.priority} priority, due ${t.due_date ? formatDate(t.due_date) : 'no date'}`).join('\n'));
    }
    if (waitingList.length) {
      out.push('## Waiting for replies');
      out.push(waitingList.slice(0, 5).map((w) => `- **${w.companies?.name || w.contacts?.name || 'Unknown'}** — ${w.subject} (${daysAgo(w.waiting_since)} days)`).join('\n'));
    }
    if (oppsList[0]) {
      out.push('### Recommended next actions');
      out.push(`1. Contact **${who(oppsList[0])}** first — ${oppsList[0].next_best_action || 'the deal needs attention'}.`);
      if (tasksList[0]) out.push(`2. Complete: ${tasksList[0].title}.`);
      if (waitingList[0]) out.push(`3. Follow up with ${waitingList[0].contacts?.name || waitingList[0].companies?.name}.`);
    }
    return out.join('\n\n');
  }

  // --------------------------------------------------------------- Follow-ups
  if (q.includes('follow') || q.includes('which leads')) {
    if (!oppsList.length) return '## Follow-ups\nThere are no open opportunities that need a follow-up right now.';
    return [
      '## Leads and opportunities to follow up',
      table(['Name', 'Contact', 'Value', 'Last contact'], oppsList.slice(0, 8).map((o) => [who(o), o.contacts?.name || '—', money(o.value), `${daysAgo(o.last_activity_at)} days ago`])),
      '### Recommended next actions\n1. Start with the oldest contact in the table.\n2. Use *Draft a follow-up email for <name>* to prepare the message.',
    ].join('\n\n');
  }

  // -------------------------------------------------------------------- Risk
  if (q.includes('risk') || q.includes('stall') || q.includes('inactive')) {
    const risky = oppsList.filter((o) => daysAgo(o.last_activity_at) > 6);
    if (!risky.length) return '## Pipeline risk\nNo opportunities currently look at risk — your pipeline is moving well.';
    return [
      `**Summary:** ${risky.length} opportunit${risky.length === 1 ? 'y has' : 'ies have'} been inactive for more than six days.`,
      '## Opportunities at risk',
      table(['Opportunity', 'Value', 'Stage', 'Inactive'], risky.map((o) => [who(o), money(o.value), o.stage, `${daysAgo(o.last_activity_at)} days`])),
      '### Recommended next actions\n1. Reach out to the highest-value account first.\n2. Offer a clear next step (call, quotation or meeting).',
    ].join('\n\n');
  }

  // ----------------------------------------------------------------- Waiting
  if (q.includes('waiting')) {
    if (!waitingList.length) return "## Waiting for replies\nYou're not waiting on anyone right now.";
    return [
      `**Summary:** You are waiting on ${waitingList.length} conversation${waitingList.length === 1 ? '' : 's'}.`,
      table(['Company', 'Contact', 'Subject', 'Waiting'], waitingList.map((w) => [w.companies?.name || '—', w.contacts?.name || '—', w.subject, `${daysAgo(w.waiting_since)} days`])),
    ].join('\n\n');
  }

  // ----------------------------------------------------------------- Summary
  if (q.includes('summar') || q.includes('happened today') || q.includes("today's")) {
    const today = new Date().toISOString().slice(0, 10);
    const { data: acts } = await supabase.from('activities').select('*').gte('occurred_at', `${today}T00:00:00`).order('occurred_at', { ascending: false });
    if (!acts?.length) return "## Today's activity\nNo recorded activity yet today.";
    return [
      `## Today's activity`,
      table(['Time', 'Activity'], acts.map((a: any) => [new Date(a.occurred_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }), a.description])),
    ].join('\n\n');
  }

  // --------------------------------------------------------------- Valuable
  if (q.includes('valuable') || q.includes('highest priority customers')) {
    if (!oppsList.length) return '## Most valuable prospects\nThere are no active opportunities yet.';
    return ['## Most valuable open opportunities', table(['Name', 'Value', 'Stage'], oppsList.slice(0, 6).map((o) => [who(o), money(o.value), o.stage]))].join('\n\n');
  }

  // ------------------------------------------------------- Named person/company
  const matched = await findEntities(supabase, ws, question);
  if (matched.contacts[0]) {
    const c = matched.contacts[0];
    return [
      `## ${c.name}`,
      table(['Field', 'Detail'], [
        ['Position', c.position || '—'],
        ['Company', c.companies?.name || '—'],
        ['Email', c.email || '—'],
        ['Phone', c.phone || '—'],
        ['Status', c.status],
        ['Last activity', `${daysAgo(c.last_activity_at)} days ago`],
      ]),
      c.ai_summary ? `**Summary:** ${c.ai_summary}` : '',
    ].filter(Boolean).join('\n\n');
  }
  if (matched.companies[0]) {
    const c = matched.companies[0];
    return [`## ${c.name}`, c.ai_summary || `No AI summary is available for ${c.name} yet.`].join('\n\n');
  }

  return [
    '## I need a little more information',
    "I can only answer from what is recorded in your CRM, email and tasks. Try asking about:",
    '- Your **priorities** today',
    '- Which **leads to follow up**',
    '- Opportunities **at risk**',
    '- Who you are **waiting for**',
    '- *Draft a follow-up email for* a named contact',
  ].join('\n');
}
