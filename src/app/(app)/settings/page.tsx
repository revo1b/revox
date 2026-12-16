import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { Upload, LogOut, Trash2, Plug, Unplug, Plus } from 'lucide-react';
import {
  updateUserProfile, updateBusinessProfile, addKnowledgeSource, changePassword,
  saveAiEmailSettings, addEmailPreset, deleteEmailPreset,
  createWorkspace, updateWorkspace, deleteWorkspace, disconnectGmail,
} from '@/lib/actions/settings';
import { logout } from '@/lib/actions/auth';
import { getWorkspaceContext, scope } from '@/lib/workspace';
import { getUserProfile } from '@/lib/profile';
import { hasMailConfig } from '@/lib/supabase/admin';
import { PageHeader } from '@/components/PageHeader';
import { formatDateTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const TABS = [
  ['profile', 'My profile'],
  ['business', 'Business'],
  ['ai-email', 'AI email instructions'],
  ['workspaces', 'Businesses'],
  ['email', 'Email (Gmail)'],
  ['knowledge', 'Knowledge'],
  ['ai', 'AI engine'],
  ['security', 'Security'],
] as const;

type SP = { tab?: string; ok?: string; error?: string; gmail?: string };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? (sp.tab as string) : 'profile';
  const supabase = await createClient();
  const ws = await getWorkspaceContext();
  const { data: { user } } = await supabase.auth.getUser();
  const profile = user ? await getUserProfile(supabase, user.id) : null;

  const hasAiKey = !!process.env.ANTHROPIC_API_KEY;
  const flash = sp.ok ? { kind: 'ok', text: sp.ok } : sp.error ? { kind: 'err', text: sp.error } : null;

  return (
    <div className="page">
      <PageHeader title="Settings" subtitle="Your profile, businesses, email connection and AI preferences." back="/" />

      {flash && <div className={`notice ${flash.kind === 'ok' ? 'notice-ok' : 'notice-err'} mb-4`}>{flash.text.slice(0, 300)}</div>}

      <div className="settings-grid">
        <nav className="panel p-2 md:sticky md:top-[80px]" aria-label="Settings sections">
          {TABS.map(([key, label]) => (
            <Link key={key} href={`/settings?tab=${key}`} className={`nav-item ${tab === key ? 'active' : ''}`}>{label}</Link>
          ))}
        </nav>

        <div className="min-w-0">
          {tab === 'profile' && (
            <form action={updateUserProfile} className="card space-y-5">
              <div>
                <div className="font-bold text-[16px]">Professional profile</div>
                <p className="text-[13px] text-ink-soft mt-1">Used in your email signature and by the AI Brain when it writes for you. Only you can see this.</p>
              </div>
              <div className="form-grid">
                <F label="Full name"><input name="full_name" defaultValue={profile?.full_name || (user?.user_metadata?.full_name as string) || ''} required maxLength={120} /></F>
                <F label="Job title"><input name="job_title" defaultValue={profile?.job_title || ''} placeholder="e.g. Sales Manager" maxLength={120} /></F>
                <F label="Company / employer"><input name="company_name" defaultValue={profile?.company_name || ''} maxLength={160} /></F>
                <F label="Login email"><input value={user?.email || ''} disabled /></F>
                <F label="Work email (shown in signature)"><input type="email" name="work_email" defaultValue={profile?.work_email || ''} maxLength={254} /></F>
                <F label="Work phone"><input name="work_phone" defaultValue={profile?.work_phone || ''} maxLength={40} /></F>
                <F label="Mobile phone"><input name="mobile_phone" defaultValue={profile?.mobile_phone || ''} maxLength={40} /></F>
                <F label="WhatsApp"><input name="whatsapp" defaultValue={profile?.whatsapp || ''} maxLength={40} /></F>
                <F label="Location"><input name="location" defaultValue={profile?.location || ''} placeholder="Dar es Salaam, Tanzania" maxLength={160} /></F>
                <F label="Time zone"><input name="timezone" defaultValue={profile?.timezone || 'Africa/Dar_es_Salaam'} maxLength={60} /></F>
                <F label="Languages"><input name="languages" defaultValue={profile?.languages || ''} placeholder="English, Swahili" maxLength={200} /></F>
                <F label="LinkedIn URL"><input type="url" name="linkedin_url" defaultValue={profile?.linkedin_url || ''} placeholder="https://" maxLength={300} /></F>
                <F label="Website URL"><input type="url" name="website_url" defaultValue={profile?.website_url || ''} placeholder="https://" maxLength={300} /></F>
                <F label="Short bio" cls="span-all"><textarea name="bio" rows={3} defaultValue={profile?.bio || ''} maxLength={1500} /></F>
                <F label="Expertise & products you sell" cls="span-all"><textarea name="expertise" rows={3} defaultValue={profile?.expertise || ''} maxLength={2500} /></F>
                <F label="Education & certifications" cls="span-all"><textarea name="education" rows={3} defaultValue={profile?.education || ''} maxLength={1500} /></F>
                <F label="Default email signature" cls="span-all"><textarea name="signature" rows={5} defaultValue={profile?.signature || ''} placeholder="Leave empty to build one from the details above" maxLength={1200} /></F>
              </div>
              <button className="btn btn-primary" type="submit">Save profile</button>
            </form>
          )}

          {tab === 'business' && <BusinessTab supabase={supabase} ws={ws} />}

          {tab === 'ai-email' && <AiEmailTab supabase={supabase} ws={ws} userId={user?.id} />}

          {tab === 'workspaces' && (
            <div className="space-y-5">
              <div className="card">
                <div className="font-bold text-[16px]">Your businesses</div>
                <p className="text-[13px] text-ink-soft mt-1">Keep contacts, deals, email and AI answers separate for each business (for example Waqily, biomedical sales). Switch between them from the top bar.</p>
              </div>
              {ws.workspaces.map((w) => (
                <form key={w.id} action={updateWorkspace} className="card space-y-4">
                  <input type="hidden" name="id" value={w.id} />
                  <div className="flex items-center gap-2 font-bold"><span className="ws-dot" style={{ background: w.color || '#1F3A5F' }} /> {w.name}{w.is_default && <span className="pill">Default</span>}</div>
                  <div className="form-grid">
                    <F label="Name"><input name="name" defaultValue={w.name} required maxLength={80} /></F>
                    <F label="Industry"><input name="industry" defaultValue={w.industry || ''} maxLength={120} /></F>
                    <F label="Colour"><input type="color" name="color" defaultValue={w.color || '#1F3A5F'} /></F>
                    <F label="Description" cls="span-all"><textarea name="description" rows={2} defaultValue={w.description || ''} maxLength={1000} /></F>
                    <F label="AI email instructions for this business" cls="span-all"><textarea name="ai_email_instructions" rows={3} defaultValue={w.ai_email_instructions || ''} maxLength={3000} placeholder="e.g. Waqily: write for law-firm partners, focus on matter and client management, never quote prices." /></F>
                    <F label="Email signature for this business" cls="span-all"><textarea name="signature" rows={4} defaultValue={w.signature || ''} maxLength={1200} /></F>
                  </div>
                  <div className="flex gap-2 justify-between flex-wrap">
                    <button className="btn btn-primary" type="submit">Save business</button>
                    {!w.is_default && (
                      <button className="btn btn-danger" type="submit" formAction={deleteWorkspace} formNoValidate name="id" value={w.id}><Trash2 size={14} /> Delete (records move to the default)</button>
                    )}
                  </div>
                </form>
              ))}
              <form action={createWorkspace} className="card space-y-4">
                <div className="font-bold flex items-center gap-1.5"><Plus size={15} /> Add a business</div>
                <div className="form-grid">
                  <F label="Name"><input name="name" required maxLength={80} placeholder="e.g. Waqily" /></F>
                  <F label="Industry"><input name="industry" maxLength={120} /></F>
                  <F label="Colour"><input type="color" name="color" defaultValue="#2F7D6D" /></F>
                  <F label="Description" cls="span-all"><textarea name="description" rows={2} maxLength={1000} /></F>
                </div>
                <button className="btn btn-primary" type="submit">Create business</button>
              </form>
            </div>
          )}

          {tab === 'email' && <EmailTab supabase={supabase} userId={user?.id} gmailFlag={sp.gmail} />}

          {tab === 'knowledge' && <KnowledgeTab supabase={supabase} ws={ws} />}

          {tab === 'ai' && (
            <div className="card max-w-[700px]">
              <p className="text-[13.5px] text-ink-soft">
                The AI Brain works out of the box with a local business-summary engine. For live, natural-language answers, set the
                <code> ANTHROPIC_API_KEY</code> environment variable on your server (optionally <code>ANTHROPIC_MODEL</code>). Keys are never exposed to the browser.
              </p>
              <div className="form-field mt-3.5">
                <label>AI provider</label>
                <select disabled><option>{hasAiKey ? 'Anthropic (Claude) — connected' : 'Local Business Engine (no key configured)'}</option></select>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="card max-w-[520px]">
              <form action={changePassword} className="space-y-3.5">
                <div className="font-bold text-[16px]">Change password</div>
                <div className="form-field"><label>New password (min. 12 characters)</label><input type="password" name="new_password" required minLength={12} maxLength={128} autoComplete="new-password" /></div>
                <button className="btn btn-primary" type="submit">Update password</button>
              </form>
              <form action={logout} className="mt-5 pt-5 border-t border-border">
                <button className="btn btn-danger" type="submit"><LogOut size={14} strokeWidth={1.7} /> Sign out</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function F({ label, children, cls }: { label: string; children: React.ReactNode; cls?: string }) {
  return <div className={`form-field ${cls || ''}`}><label>{label}</label>{children}</div>;
}

async function BusinessTab({ supabase, ws }: { supabase: any; ws: any }) {
  const { data: b } = await supabase.from('business_profile').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle();
  return (
    <form action={updateBusinessProfile} className="card space-y-4">
      <div className="font-bold text-[16px]">Business information</div>
      <div className="form-grid">
        <F label="Business name"><input name="business_name" defaultValue={b?.business_name || ''} maxLength={160} /></F>
        <F label="Industry"><input name="industry" defaultValue={b?.industry || ''} maxLength={160} /></F>
        <F label="Description" cls="span-all"><textarea name="description" rows={3} defaultValue={b?.description || ''} maxLength={2500} /></F>
        <F label="Products & services" cls="span-all"><textarea name="services" rows={4} defaultValue={b?.services || ''} maxLength={2500} /></F>
      </div>
      <button className="btn btn-primary" type="submit">Save business info</button>
    </form>
  );
}

async function AiEmailTab({ supabase, ws, userId }: { supabase: any; ws: any; userId?: string }) {
  const [{ data: s }, { data: presets }] = await Promise.all([
    supabase.from('ai_email_settings').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('ai_email_presets').select('*').order('created_at'),
  ]);
  return (
    <div className="space-y-5">
      <form action={saveAiEmailSettings} className="card space-y-4">
        <div>
          <div className="font-bold text-[16px]">AI email instructions</div>
          <p className="text-[13px] text-ink-soft mt-1">These rules are applied every time the AI Brain drafts an email for you. The AI only creates drafts; you always review and send. Instructions cannot make the AI invent prices, facts or promises.</p>
        </div>
        <div className="form-grid">
          <F label="Tone">
            <select name="tone" defaultValue={s?.tone || 'friendly-professional'}>
              <option value="formal">Formal</option>
              <option value="friendly-professional">Friendly professional</option>
              <option value="direct">Direct and concise</option>
            </select>
          </F>
          <F label="Language">
            <select name="default_language" defaultValue={s?.default_language || 'auto'}>
              <option value="auto">Match the recipient</option>
              <option value="English">English</option>
              <option value="Swahili">Swahili</option>
              <option value="English and Swahili">English with Swahili greeting</option>
            </select>
          </F>
          <F label="Length">
            <select name="length" defaultValue={s?.length || 'standard'}>
              <option value="short">Short</option>
              <option value="standard">Standard</option>
              <option value="detailed">Detailed</option>
            </select>
          </F>
          <F label="Greeting style"><input name="greeting_style" defaultValue={s?.greeting_style || ''} placeholder="Dear Mr/Ms {Surname}," maxLength={200} /></F>
          <F label="Sign-off style"><input name="signoff_style" defaultValue={s?.signoff_style || ''} placeholder="Kind regards," maxLength={200} /></F>
          <F label="Standing instructions" cls="span-all"><textarea name="global_instructions" rows={4} defaultValue={s?.global_instructions || ''} maxLength={4000} placeholder="e.g. Be concise and professional. Always end with a clear next step." /></F>
          <F label="Always include" cls="span-2"><textarea name="always_include" rows={3} defaultValue={s?.always_include || ''} maxLength={2000} /></F>
          <F label="Never say / avoid"><textarea name="always_avoid" rows={3} defaultValue={s?.always_avoid || ''} maxLength={2000} placeholder="e.g. No slang. Never promise delivery dates." /></F>
          <F label="Example emails you like (optional, paste 2–5)" cls="span-all"><textarea name="example_emails" rows={6} defaultValue={s?.example_emails || ''} maxLength={8000} /></F>
        </div>
        <button className="btn btn-primary" type="submit">Save instructions</button>
      </form>

      <div className="card space-y-3">
        <div className="font-bold text-[16px]">Email types (presets)</div>
        <p className="text-[13px] text-ink-soft">Reusable rules for a kind of email, e.g. “Cold outreach”, “Quotation cover note”, “Follow-up”. Mention the name when you ask the AI to draft.</p>
        {(presets ?? []).map((p: any) => (
          <form key={p.id} action={deleteEmailPreset} className="flex items-start justify-between gap-3 border border-border rounded-sm px-3 py-2.5">
            <div className="min-w-0">
              <div className="font-semibold text-[13.5px]">{p.name}{p.workspace_id && <span className="ws-chip">{ws.workspaces.find((w: any) => w.id === p.workspace_id)?.name || 'Business'}</span>}</div>
              <div className="text-[12.5px] text-ink-soft whitespace-pre-wrap">{p.instructions}</div>
            </div>
            <input type="hidden" name="id" value={p.id} />
            <button className="btn btn-sm btn-danger" type="submit" aria-label={`Delete ${p.name}`}><Trash2 size={13} /></button>
          </form>
        ))}
        <form action={addEmailPreset} className="pt-3 border-t border-border form-grid">
          <F label="Name"><input name="name" required maxLength={80} placeholder="Cold outreach" /></F>
          <F label="Applies to">
            <select name="workspace_id" defaultValue="">
              <option value="">All businesses</option>
              {ws.workspaces.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </F>
          <F label="Instructions" cls="span-all"><textarea name="instructions" rows={3} required maxLength={2000} /></F>
          <div className="span-all"><button className="btn btn-primary" type="submit"><Plus size={14} /> Add preset</button></div>
        </form>
      </div>
    </div>
  );
}

async function EmailTab({ supabase, userId, gmailFlag }: { supabase: any; userId?: string; gmailFlag?: string }) {
  const { data: acc } = await supabase.from('email_accounts').select('email, status, last_sync_at, created_at').eq('user_id', userId).maybeSingle();
  const configured = hasMailConfig();
  return (
    <div className="card max-w-[760px] space-y-4">
      <div>
        <div className="font-bold text-[16px]">Gmail connection</div>
        <p className="text-[13px] text-ink-soft mt-1">Connect your Gmail or Google Workspace mailbox to send email from Revox and see replies to those emails here. Revox only imports replies to conversations it started — it does not copy your whole inbox. You can disconnect at any time.</p>
      </div>
      {gmailFlag === 'connected' && <div className="notice notice-ok">Gmail connected.</div>}
      {!configured && (
        <div className="notice notice-warn">Email is not configured on the server yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY, SUPABASE_SERVICE_ROLE_KEY and APP_URL (see the README).</div>
      )}
      {acc ? (
        <>
          <div className="border border-border rounded-sm divide-y divide-border text-[13.5px]">
            <div className="px-3 py-2 flex justify-between"><span className="text-ink-soft">Mailbox</span><b>{acc.email}</b></div>
            <div className="px-3 py-2 flex justify-between"><span className="text-ink-soft">Status</span><b>{acc.status === 'needs_reauth' ? 'Needs reconnecting' : 'Connected'}</b></div>
            <div className="px-3 py-2 flex justify-between"><span className="text-ink-soft">Last sync</span><b>{acc.last_sync_at ? formatDateTime(acc.last_sync_at) : 'Not yet'}</b></div>
          </div>
          <div className="flex gap-2 flex-wrap">
            {configured && <a className="btn" href="/api/google/connect"><Plug size={14} /> {acc.status === 'needs_reauth' ? 'Reconnect Gmail' : 'Reconnect / switch account'}</a>}
            <form action={disconnectGmail}><button className="btn btn-danger" type="submit"><Unplug size={14} /> Disconnect</button></form>
          </div>
        </>
      ) : (
        configured && <a className="btn btn-primary" href="/api/google/connect"><Plug size={14} /> Connect Gmail</a>
      )}
    </div>
  );
}

async function KnowledgeTab({ supabase, ws }: { supabase: any; ws: any }) {
  const { data: knowledge } = await scope(supabase.from('knowledge_sources').select('*').order('created_at', { ascending: false }), ws);
  return (
    <div className="card">
      <div className="section-label">Business knowledge{ws.active && <span className="ws-chip">{ws.active.name}</span>}</div>
      {!knowledge?.length && <div className="text-[13px] text-ink-faint">Nothing added yet.</div>}
      {knowledge?.map((k: any) => (
        <div className="timeline-item" key={k.id}>
          <div className="timeline-text"><b>{k.title}</b> <span className="text-ink-faint text-xs">({k.type})</span></div>
        </div>
      ))}
      <form action={addKnowledgeSource} className="mt-4 pt-4 border-t border-border space-y-3.5">
        <div className="form-grid">
          <F label="Title"><input name="title" required maxLength={200} /></F>
          <F label="Type">
            <select name="type" defaultValue="document">
              <option value="document">Document</option>
              <option value="product">Product</option>
              <option value="pricing">Pricing</option>
              <option value="sales">Sales knowledge</option>
              <option value="policy">Policy</option>
            </select>
          </F>
          <F label="Content / notes" cls="span-all"><textarea name="content" rows={4} maxLength={20000} /></F>
          <F label="Upload file (PDF, DOCX, XLSX, PPTX, image)" cls="span-all"><input type="file" name="file" /></F>
        </div>
        <button className="btn btn-primary" type="submit"><Upload size={14} strokeWidth={1.7} /> Add to knowledge base</button>
      </form>
      <p className="text-xs text-ink-faint mt-3">File uploads are stored in a private Supabase Storage bucket named <code>knowledge</code> — create it once (Storage → New bucket, private).</p>
    </div>
  );
}
