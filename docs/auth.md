# REVOX — auth.md

## Model
REVOX is a **single-owner** system. One person signs in. Every authenticated user can read and write all business tables (RLS policy `auth.role() = 'authenticated'`). That is only safe if **nobody else can create an account**.

### Mandatory Supabase settings
1. Authentication → Providers → Email → **disable "Allow new users to sign up"**. Create the owner account manually (Dashboard → Authentication → Users → Add user).
2. Enable **email confirmations** and, in Authentication → Multi-factor, **enable TOTP MFA** for the owner account.
3. Authentication → Attack Protection: enable CAPTCHA and leaked-password protection; keep rate limits at defaults or stricter.
4. Set Site URL and Redirect URLs to the production domain only.

## Authentication
- Supabase Auth (email + password). No custom crypto or session scheme.
- Password policy: minimum **12 characters** when changed in Settings (server-enforced); use a password manager; unique password.
- Sessions: Supabase SSR cookies (HttpOnly, Secure in production, SameSite=Lax); no tokens in localStorage. The middleware refreshes the session on every request and unauthenticated users are redirected to `/login`.
- Every server action and API route calls `supabase.auth.getUser()` (server-verified) before acting. Pages under `(app)` also redirect to `/login` in the layout.
- Login errors are generic ("Invalid email or password"); no user enumeration.
- Sign out is server-side.

## Authorisation
- Deny by default: RLS enabled on every table. Per-user tables (`user_profiles`, `ai_email_settings`, `ai_email_presets`, `email_accounts`) additionally restrict rows to `user_id = auth.uid()`.
- `email_accounts` (Gmail connection): the browser client can read only non-secret columns; the encrypted refresh token is readable and writable **only** by server code using the service-role key. Column privileges are revoked from `anon` and `authenticated`.
- User and workspace identity are derived from the session and validated cookie, never from request parameters. Workspace ids supplied by the client are checked against the workspaces the signed-in user can read.
- AI conversations are stored per user and fetched with the user's id.

## Gmail (Google OAuth 2.0)
- Scopes: `openid`, `userinfo.email`, `gmail.send`, `gmail.readonly` (least needed for send + reply sync). Both Gmail scopes must be granted or the connection is rejected.
- Authorization-code flow with a random `state` (HttpOnly cookie, compared on callback). `access_type=offline` + `prompt=consent` to obtain a refresh token.
- The refresh token is encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) before storage; access tokens are short-lived and never stored.
- `invalid_grant` marks the mailbox `needs_reauth`; the user sees a reconnect prompt.
- Revocation: Settings → Email → Disconnect, or https://myaccount.google.com/permissions.
- Google treats Gmail scopes as sensitive/restricted. For one personal account, keep the OAuth consent screen in **Testing** mode with yourself as a test user (refresh tokens expire after 7 days in Testing — publish the app as "Internal" if you use Google Workspace, or complete Google verification for production use).

## Cron / machine access
`/api/cron/email-sync` accepts only `Authorization: Bearer $CRON_SECRET`, compared in constant time. Vercel Cron sends this automatically when `CRON_SECRET` is set.

## Audit events recorded
Gmail connect/disconnect, email sent, password changed, workspace created/updated/deleted, settings saved.
