# REVOX — security.md

Scope: single-owner business operating system (Next.js 15 App Router, Supabase Postgres/Auth/Storage, Gmail API, optional Anthropic API). Hosting assumed: Vercel + Supabase.

## Principles
Least privilege · defence in depth (UI checks are not security; enforcement is server-side and in the database) · fail closed · never trust client or email content.

## Application controls (implemented)
| Control | Where |
|---|---|
| Server-side input validation and length limits on every form action | `src/lib/validate.ts`, `src/lib/actions/*` |
| Allow-lists for enumerated fields (tone, length, folder, op, status) | `oneOf()` |
| UUID checks before any id is used in a query | `isUuid()` |
| Email header-injection guard (CR/LF stripped from From/To/Cc/Subject/In-Reply-To) | `headerSafe()`, `buildMime()` (tested) |
| Recipient list parsed and validated, max 5 To / 10 Cc | `parseAddressList()` |
| AI/Markdown output rendered by a safe renderer: no `dangerouslySetInnerHTML`, links limited to http/https/mailto | `src/components/Markdown.tsx` |
| Email bodies rendered as text (`whitespace-pre-wrap`), never as HTML | `email/page.tsx` |
| OAuth CSRF: random `state` stored in an HttpOnly cookie and compared on callback | `api/google/*` |
| Cron endpoint requires `Authorization: Bearer $CRON_SECRET` (timing-safe compare) | `api/cron/email-sync` |
| Manual sync throttled (20 s); AI chat rate-limited (20 req/min/user) | `api/email/sync`, `api/ai/chat` |
| Generic user-facing errors; details never include stack traces or tokens | actions + routes |
| Workspace cookie is HttpOnly, SameSite=Lax, Secure in production, and validated against the user's own workspaces | `actions/workspaces.ts` |
| Server Actions carry Next.js built-in Origin/Host CSRF protection | Next.js 15 |

## Headers (`next.config.mjs`)
HSTS (2 years, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation, payment disabled), CSP (`default-src 'self'`, `object-src 'none'`, `form-action 'self'`, `connect-src` limited to self + Supabase). `X-Powered-By` removed.
Known limitation: CSP allows `'unsafe-inline'` scripts because Next.js injects inline bootstrap scripts. Moving to nonce-based CSP is a planned hardening step.

## Secrets
- Never in Git, client bundles, logs or screenshots. `.env*` is git-ignored.
- Server-only variables: `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `ANTHROPIC_API_KEY`. None has a `NEXT_PUBLIC_` prefix.
- Rotate every 90 days and immediately on suspected exposure. The repository's `fix-and-push` scripts exist because secrets were once committed: **treat any key that was ever in Git history as compromised and rotate it.**
- Enable GitHub secret scanning and push protection.

## Dependencies and build
Lockfile committed; install with `npm ci`; run `npm audit --omit=dev` in CI and fail on high/critical; patch critical issues within 7 days; review new packages before adding.

## Infrastructure
HTTPS only; separate Supabase projects and keys for development and production; database not publicly reachable except through Supabase's API with RLS; MFA on GitHub, Vercel, Supabase, Google Cloud, domain registrar and the mailbox.
SPF, DKIM and DMARC on any sending domain.

## Logging and monitoring
`audit_logs` records: Gmail connected/disconnected, emails sent, password change, workspace changes. Never log passwords, tokens, email bodies or API keys. Review Supabase Auth logs for failed logins; alert on repeated failures and on `needs_reauth` mailbox status.

## Incident response
1. Contain: revoke the Google grant (myaccount.google.com/permissions), rotate `TOKEN_ENCRYPTION_KEY`, Supabase keys and `CRON_SECRET`, sign out all sessions.
2. Assess what data the affected key could reach. 3. Notify affected people and the regulator within legal deadlines (Tanzania Personal Data Protection Act 2022; GDPR where relevant). 4. Post-mortem within 5 working days.
