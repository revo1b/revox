import { createClient } from '@/lib/supabase/server';
import { getWorkspaceContext, scope } from '@/lib/workspace';
import { EmailEditor } from '@/components/EmailEditor';
import { PageHeader } from '@/components/PageHeader';
import { parseAiDraft } from '@/lib/email/parseDraft';
import { defaultSignature, getUserProfile, displayNameOf } from '@/lib/profile';
import { isUuid, isEmail } from '@/lib/validate';

export const dynamic = 'force-dynamic';

export default async function ComposePage({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string; to?: string; subject?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createClient();
  const ws = await getWorkspaceContext();
  const { data: { user } } = await supabase.auth.getUser();

  const [{ data: contacts }, { data: account }, profile] = await Promise.all([
    scope(supabase.from('contacts').select('id, name, email').not('email', 'is', null).order('name').limit(1000), ws),
    user ? supabase.from('email_accounts').select('email, status').eq('user_id', user.id).maybeSingle() : Promise.resolve({ data: null }),
    user ? getUserProfile(supabase, user.id) : Promise.resolve(null),
  ]);

  let subject = (sp.subject || '').slice(0, 300);
  let body = '';
  if (isUuid(sp.draft)) {
    const { data: msg } = await supabase.from('ai_messages').select('content, role').eq('id', sp.draft).maybeSingle();
    if (msg?.role === 'assistant') {
      const parsed = parseAiDraft(msg.content);
      subject = parsed.subject || subject;
      body = parsed.body;
    }
  }
  if (!body) {
    const sig = ws.active?.signature || profile?.signature || defaultSignature(profile, displayNameOf(user, profile));
    body = sig ? `\n\n${sig}` : '';
  }

  const to = sp.to && isEmail(sp.to) ? sp.to : '';
  const known = (contacts ?? []).find((c: any) => c.email?.toLowerCase() === to.toLowerCase());
  const mailbox = account as { email: string; status: string } | null;

  return (
    <div className="page">
      <PageHeader
        title="Compose email"
        subtitle="Revox never sends automatically — you always review before it goes out. Everyone you email is saved as a contact."
        back="/email"
        backLabel="Email"
      />
      {sp.error && <div className="notice notice-err mb-4">{sp.error.slice(0, 300)}</div>}
      <div className="panel p-5 max-w-[1100px]">
        <EmailEditor
          mode="compose"
          defaults={{ to, toName: known?.name || '', subject, body }}
          contacts={(contacts ?? []).map((c: any) => ({ id: c.id, name: c.name, email: c.email }))}
          gmailEmail={mailbox && mailbox.status !== 'needs_reauth' ? mailbox.email : null}
        />
      </div>
    </div>
  );
}
