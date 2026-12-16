import { headerSafe } from '@/lib/validate';

/**
 * Minimal Gmail / Google OAuth client using fetch (no SDK dependency).
 * SERVER ONLY.
 */

export const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
];

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function appUrl(): string {
  return (process.env.APP_URL || '').replace(/\/+$/, '');
}

export function redirectUri(): string {
  return `${appUrl()}/api/google/callback`;
}

export function buildAuthUrl(state: string, loginHint?: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // guarantees a refresh token is returned
    include_granted_scopes: 'true',
    state,
  });
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params.toString()}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      ...body,
    }),
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.error_description || json?.error || `Google token request failed (${res.status})`);
    (err as any).code = json?.error;
    throw err;
  }
  return json as TokenResponse;
}

export function exchangeCode(code: string) {
  return tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
}

export async function refreshAccessToken(refreshToken: string): Promise<string> {
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  return t.access_token;
}

export async function fetchGoogleEmail(accessToken: string): Promise<{ email: string; name: string | null }> {
  const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Could not read the Google account email.');
  const json = await res.json();
  if (!json.email) throw new Error('Google did not return an email address.');
  return { email: String(json.email).toLowerCase(), name: json.name ?? null };
}

async function gmailFetch(accessToken: string, path: string, init?: RequestInit) {
  const res = await fetch(`${GMAIL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `Gmail request failed (${res.status})`;
    const err = new Error(msg);
    (err as any).status = res.status;
    throw err;
  }
  return json;
}

/* ---------------------------------------------------------------- MIME */

function encodeWord(value: string): string {
  const v = headerSafe(value);
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(v)) return v;
  return `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}

function formatAddress(name: string | undefined, email: string): string {
  const e = headerSafe(email);
  if (!name) return e;
  const n = headerSafe(name).replace(/["\\]/g, '');
  // eslint-disable-next-line no-control-regex
  const display = /^[\x20-\x7E]*$/.test(n) ? `"${n}"` : encodeWord(n);
  return `${display} <${e}>`;
}

export type OutgoingMail = {
  fromEmail: string;
  fromName?: string;
  to: { email: string; name?: string }[];
  cc?: { email: string; name?: string }[];
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string | null;
};

export function buildMime(mail: OutgoingMail): string {
  const lines: string[] = [];
  lines.push(`From: ${formatAddress(mail.fromName, mail.fromEmail)}`);
  lines.push(`To: ${mail.to.map((a) => formatAddress(a.name, a.email)).join(', ')}`);
  if (mail.cc?.length) lines.push(`Cc: ${mail.cc.map((a) => formatAddress(a.name, a.email)).join(', ')}`);
  lines.push(`Subject: ${encodeWord(mail.subject || '(no subject)')}`);
  if (mail.inReplyTo) lines.push(`In-Reply-To: ${headerSafe(mail.inReplyTo)}`);
  if (mail.references) lines.push(`References: ${headerSafe(mail.references)}`);
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  const b64 = Buffer.from(mail.body.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64');
  lines.push(b64.replace(/(.{76})/g, '$1\r\n'));
  return lines.join('\r\n');
}

export async function sendRaw(accessToken: string, mime: string, threadId?: string | null) {
  const raw = Buffer.from(mime, 'utf8').toString('base64url');
  const body: Record<string, string> = { raw };
  if (threadId) body.threadId = threadId;
  return (await gmailFetch(accessToken, '/messages/send', { method: 'POST', body: JSON.stringify(body) })) as {
    id: string;
    threadId: string;
  };
}

/* ------------------------------------------------------------ Reading */

export async function listMessageRefs(accessToken: string, query: string, max = 100) {
  const params = new URLSearchParams({ q: query, maxResults: String(max) });
  const json = await gmailFetch(accessToken, `/messages?${params.toString()}`);
  return (json.messages ?? []) as { id: string; threadId: string }[];
}

type Part = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  parts?: Part[];
  headers?: { name: string; value: string }[];
};

export type ParsedMessage = {
  id: string;
  threadId: string;
  internalDate: Date;
  fromName: string;
  fromEmail: string;
  to: string;
  cc: string;
  subject: string;
  rfcMessageId: string | null;
  references: string | null;
  labelIds: string[];
  body: string;
};

function header(headers: { name: string; value: string }[] | undefined, name: string): string {
  return headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
}

function decodeB64Url(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf8');
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findBody(part: Part | undefined): { text?: string; html?: string } {
  if (!part) return {};
  const result: { text?: string; html?: string } = {};
  const walk = (p: Part) => {
    if (p.filename) return; // attachment
    if (p.mimeType === 'text/plain' && p.body?.data && result.text === undefined) result.text = decodeB64Url(p.body.data);
    else if (p.mimeType === 'text/html' && p.body?.data && result.html === undefined) result.html = decodeB64Url(p.body.data);
    p.parts?.forEach(walk);
  };
  walk(part);
  return result;
}

/** Removes the quoted earlier conversation so only the new reply is shown. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^On .{5,200}wrote:\s*$/i.test(line.trim())) break;
    if (/^On .{5,200}$/i.test(line.trim()) && /wrote:\s*$/i.test((lines[i + 1] || '').trim())) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line.trim())) break;
    if (/^From:\s.+/.test(line) && /^(Sent|Date):/i.test(lines[i + 1] || '')) break;
    if (line.startsWith('>')) continue;
    out.push(line);
  }
  const trimmed = out.join('\n').trim();
  return trimmed || text.trim();
}

function parseFrom(value: string): { name: string; email: string } {
  const m = value.match(/^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/);
  if (m) return { name: (m[1] || '').trim(), email: m[2].trim().toLowerCase() };
  return { name: '', email: value.trim().toLowerCase() };
}

export async function getParsedMessage(accessToken: string, id: string): Promise<ParsedMessage> {
  const msg = await gmailFetch(accessToken, `/messages/${encodeURIComponent(id)}?format=full`);
  const headers = msg.payload?.headers as { name: string; value: string }[] | undefined;
  const { text, html } = findBody(msg.payload);
  const rawBody = text ?? (html ? htmlToText(html) : '') ?? '';
  const from = parseFrom(header(headers, 'From'));
  return {
    id: msg.id,
    threadId: msg.threadId,
    internalDate: new Date(Number(msg.internalDate) || Date.now()),
    fromName: from.name,
    fromEmail: from.email,
    to: header(headers, 'To'),
    cc: header(headers, 'Cc'),
    subject: header(headers, 'Subject'),
    rfcMessageId: header(headers, 'Message-ID') || header(headers, 'Message-Id') || null,
    references: header(headers, 'References') || null,
    labelIds: (msg.labelIds ?? []) as string[],
    body: stripQuoted(rawBody).slice(0, 60000),
  };
}

/** Fetches only the RFC Message-ID of a message (used right after sending, for reply threading). */
export async function getRfcMessageId(accessToken: string, id: string): Promise<string | null> {
  try {
    const msg = await gmailFetch(
      accessToken,
      `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Message-ID`
    );
    return header(msg.payload?.headers, 'Message-ID') || null;
  } catch {
    return null;
  }
}
