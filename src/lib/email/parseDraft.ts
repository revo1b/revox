/** Extracts subject and body from an AI email draft (`**Subject:** …`, body, `---`, review note). */
export function parseAiDraft(content: string): { subject: string; body: string } {
  const text = (content || '').replace(/\r\n/g, '\n');
  const m = text.match(/\*\*Subject:\*\*\s*(.+)/i);
  const subject = (m?.[1] || '').replace(/[*_`]/g, '').trim().slice(0, 300);
  let rest = m ? text.slice((m.index ?? 0) + m[0].length) : text;
  const cut = rest.search(/\n-{3,}\s*(\n|$)/);
  if (cut >= 0) rest = rest.slice(0, cut);
  const body = rest
    .replace(/^\s+/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
  return { subject, body };
}
