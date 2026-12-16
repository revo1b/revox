/** Small, dependency-free input validation helpers used by server actions and routes. */

const EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/;

export function clean(value: FormDataEntryValue | null | undefined, max = 500): string {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

/** Multi-line text (keeps line breaks). */
export function cleanText(value: FormDataEntryValue | null | undefined, max = 5000): string {
  return String(value ?? '').replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Strip CR/LF so a value can never inject extra email headers. */
export function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function isUuid(value: string | null | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export type ParsedAddress = { name: string; email: string };

/** Parses "Name <a@b.com>", "a@b.com" or comma-separated lists. Invalid entries are dropped. */
export function parseAddressList(input: string, limit = 10): ParsedAddress[] {
  const out: ParsedAddress[] = [];
  const parts = input.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const m = part.match(/^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/);
    const email = normalizeEmail(m ? m[2] : part);
    const name = m ? (m[1] || '').trim() : '';
    if (isEmail(email) && !out.some((o) => o.email === email)) out.push({ name, email });
    if (out.length >= limit) break;
  }
  return out;
}

/** "john.doe_smith@x.com" -> "John Doe Smith" (used only when no real name is available). */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] || email;
  const words = local.replace(/[0-9]+/g, ' ').split(/[._\-+\s]+/).filter(Boolean);
  if (!words.length) return email;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
