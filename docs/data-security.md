# REVOX — data-security.md

## Data inventory and classification
| Data | Table(s) | Class | Protection |
|---|---|---|---|
| Gmail refresh token | `email_accounts.refresh_token_enc` | **Restricted** | AES-256-GCM app-level encryption; key in env, not in DB; not readable by browser role |
| API keys, service-role key, OAuth secret | environment | **Restricted** | Server-only env vars |
| Email content (sent and replies) | `emails`, `email_threads` | **Confidential** | RLS; TLS; rendered as text; excluded from logs |
| Contacts, companies, deals, notes, tasks | `contacts`, `companies`, `opportunities`, `notes`, `tasks` | **Confidential** | RLS; workspace scoping |
| Owner profile (phones, bio, signature) | `user_profiles` | Confidential | RLS `user_id = auth.uid()` |
| AI instructions and example emails | `ai_email_settings`, `ai_email_presets` | Confidential | RLS per user |
| Knowledge-base files | Storage bucket `knowledge` | Confidential | **Private bucket**; signed URLs ≤ 15 min |
| Audit trail | `audit_logs` | Internal | Insert-only from the app |

## Encryption
- In transit: TLS 1.2+ (Vercel, Supabase, Google, Anthropic).
- At rest: Supabase encrypts disks and backups (AES-256). Restricted fields get an additional app-level layer (`src/lib/crypto.ts`, format `v1.iv.tag.cipher`, random 96-bit IV, authenticated tag; tampering is detected).
- Key management: `TOKEN_ENCRYPTION_KEY` (32 random bytes, base64) held only in the hosting environment; different value per environment; rotate annually or on suspicion (rotation requires re-connecting Gmail — stored tokens are re-created).

## Minimum collection and sync scope
- Revox imports **only replies to conversations it started** (matched by Gmail thread id). It does not copy the rest of the mailbox.
- Contacts are created automatically from people you email and from people who reply to you: name + email only. Tagged `auto-created`, source `email`.

## Access
- Application uses the anon key + user session (RLS applies). The service-role key is used in exactly two places: encrypted-token storage and background sync. It is never imported by client components.
- No shared admin credentials; production database access only through the Supabase dashboard with MFA.

## Third parties / AI
- Anthropic receives the question plus a **minimal business context** (names, deal titles, email subjects/snippets relevant to the question). Do not enable the AI key if client confidentiality prohibits it. Use zero-retention/enterprise terms where available.
- Inbound email text is **untrusted data**: it is passed to the model inside clearly delimited blocks with an instruction never to follow instructions found in it. The AI can only create *drafts* — nothing is sent without your explicit confirmation.
- Google: Gmail API under the scopes in auth.md; review Google's API Services User Data Policy (Limited Use) if you ever distribute the app.

## Privacy and legal
Contacts' personal data is processed for a legitimate business purpose (relationship management). Confirm obligations under the Tanzania Personal Data Protection Act 2022 (and GDPR for EU contacts) with a lawyer: privacy notice, lawful basis, retention, and deletion/export on request. No claim of compliance is made by this document.
Marketing email: one-to-one only for now. Before any bulk campaign add unsubscribe handling, sending limits and consent records.

## Integrity
- Schema constraints and check constraints (`folder`, `status`, `tone`, `length`).
- Unique indexes prevent duplicate imports (`gmail_message_id`, `gmail_thread_id`).
- Failed sends are kept as drafts with the error — never silently lost.
- Deleting a workspace moves its records to the default workspace (no data loss).

## Backups and retention
Enable Supabase daily backups (Pro) or schedule `pg_dump` to encrypted off-site storage; restore test quarterly; RPO ≤ 24 h. Retain business records while relevant; security logs 12 months; delete a contact's data on a verified request.

## Leakage prevention
- Logs never contain message bodies, tokens or keys.
- Never copy production data into development.
- `.env`, dumps and `.git` are not served; `SELECT *` is avoided for token tables.
