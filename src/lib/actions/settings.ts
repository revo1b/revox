'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getWorkspaceContext } from '@/lib/workspace';
import { clean, cleanText, isEmail, isUuid, oneOf } from '@/lib/validate';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

function backTo(tab: string, params: Record<string, string> = {}): never {
  const q = new URLSearchParams({ tab, ...params });
  redirect(`/settings?${q.toString()}`);
}

function httpUrl(value: string): string {
  if (!value) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString().slice(0, 300) : '';
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ Profile */

export async function updateUserProfile(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const full_name = clean(formData.get('full_name'), 120);
  if (!full_name) backTo('profile', { error: 'Full name is required.' });

  const workEmail = clean(formData.get('work_email'), 254).toLowerCase();
  if (workEmail && !isEmail(workEmail)) backTo('profile', { error: 'The work email address is not valid.' });

  const row = {
    user_id: user.id,
    full_name,
    job_title: clean(formData.get('job_title'), 120),
    company_name: clean(formData.get('company_name'), 160),
    work_email: workEmail,
    work_phone: clean(formData.get('work_phone'), 40),
    mobile_phone: clean(formData.get('mobile_phone'), 40),
    whatsapp: clean(formData.get('whatsapp'), 40),
    location: clean(formData.get('location'), 160),
    timezone: clean(formData.get('timezone'), 60) || 'Africa/Dar_es_Salaam',
    languages: clean(formData.get('languages'), 200),
    bio: cleanText(formData.get('bio'), 1500),
    expertise: cleanText(formData.get('expertise'), 2500),
    education: cleanText(formData.get('education'), 1500),
    linkedin_url: httpUrl(clean(formData.get('linkedin_url'), 300)),
    website_url: httpUrl(clean(formData.get('website_url'), 300)),
    signature: cleanText(formData.get('signature'), 1200),
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase.from('user_profiles').upsert(row, { onConflict: 'user_id' });
  if (error) backTo('profile', { error: 'Could not save your profile. Run the latest database migration, then try again.' });

  await supabase.auth.updateUser({ data: { full_name, role: (user.user_metadata?.role as string) || 'owner' } });
  await supabase.from('audit_logs').insert({ action: 'Updated profile', details: full_name });
  revalidatePath('/', 'layout');
  backTo('profile', { ok: 'Profile saved.' });
}

/* ----------------------------------------------------------------- Business */

export async function updateBusinessProfile(formData: FormData) {
  const supabase = await createClient();
  const business_name = clean(formData.get('business_name'), 160);
  const industry = clean(formData.get('industry'), 160);
  const description = cleanText(formData.get('description'), 2500);
  const services = cleanText(formData.get('services'), 2500);

  if (!business_name) backTo('business', { error: 'Business name is required.' });

  const { data: existing } = await supabase.from('business_profile').select('id').order('updated_at', { ascending: false }).limit(1).maybeSingle();

  if (existing) {
    await supabase.from('business_profile').update({ business_name, industry, description, services, updated_at: new Date().toISOString() }).eq('id', existing.id);
  } else {
    await supabase.from('business_profile').insert({ business_name, industry, description, services });
  }

  await supabase.from('audit_logs').insert({ action: 'Updated business profile', details: business_name });
  revalidatePath('/settings');
  backTo('business', { ok: 'Business information saved.' });
}

/* ---------------------------------------------------------------- Knowledge */

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export async function addKnowledgeSource(formData: FormData) {
  const supabase = await createClient();
  const ctx = await getWorkspaceContext();
  const title = clean(formData.get('title'), 200);
  const type = oneOf(clean(formData.get('type'), 20), ['document', 'product', 'pricing', 'sales', 'policy', 'profile'] as const, 'document');
  const content = cleanText(formData.get('content'), 20000);
  const file = formData.get('file') as File | null;

  if (!title) backTo('knowledge', { error: 'A title is required.' });

  let file_path: string | null = null;
  if (file && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) backTo('knowledge', { error: 'File is too large (10 MB maximum).' });
    const safeName = `${Date.now()}_${file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)}`;
    const { data, error } = await supabase.storage.from('knowledge').upload(safeName, file, { upsert: false });
    if (!error && data) file_path = data.path;
  }

  await supabase.from('knowledge_sources').insert({ title, type, content, file_path, workspace_id: ctx.writeId });
  await supabase.from('audit_logs').insert({ action: 'Added knowledge source', details: title });
  revalidatePath('/settings');
  backTo('knowledge', { ok: 'Added to the knowledge base.' });
}

/* ----------------------------------------------------------------- Security */

export async function changePassword(formData: FormData) {
  const supabase = await createClient();
  const new_password = String(formData.get('new_password') || '');

  if (new_password.length < 12) backTo('security', { error: 'Use at least 12 characters.' });
  if (new_password.length > 128) backTo('security', { error: 'Password is too long (128 characters maximum).' });

  const { error } = await supabase.auth.updateUser({ password: new_password });
  if (error) backTo('security', { error: 'Could not update the password. Please sign in again and retry.' });
  await supabase.from('audit_logs').insert({ action: 'Password changed', details: '' });
  backTo('security', { ok: 'Password updated.' });
}

/* ------------------------------------------------------ AI email instructions */

const TONES = ['formal', 'friendly-professional', 'direct'] as const;
const LENGTHS = ['short', 'standard', 'detailed'] as const;

export async function saveAiEmailSettings(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const row = {
    user_id: user.id,
    global_instructions: cleanText(formData.get('global_instructions'), 4000),
    tone: oneOf(clean(formData.get('tone'), 30), TONES, 'friendly-professional'),
    default_language: clean(formData.get('default_language'), 30) || 'auto',
    length: oneOf(clean(formData.get('length'), 20), LENGTHS, 'standard'),
    greeting_style: clean(formData.get('greeting_style'), 200),
    signoff_style: clean(formData.get('signoff_style'), 200),
    always_avoid: cleanText(formData.get('always_avoid'), 2000),
    always_include: cleanText(formData.get('always_include'), 2000),
    example_emails: cleanText(formData.get('example_emails'), 8000),
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from('ai_email_settings').upsert(row, { onConflict: 'user_id' });
  if (error) backTo('ai-email', { error: 'Could not save. Run the latest database migration, then try again.' });

  await supabase.from('audit_logs').insert({ action: 'Updated AI email instructions', details: '' });
  revalidatePath('/settings');
  backTo('ai-email', { ok: 'AI email instructions saved.' });
}

export async function addEmailPreset(formData: FormData) {
  const supabase = await createClient();
  const name = clean(formData.get('name'), 80);
  const instructions = cleanText(formData.get('instructions'), 2000);
  const wsRaw = clean(formData.get('workspace_id'), 40);
  if (!name || !instructions) backTo('ai-email', { error: 'Give the email type a name and instructions.' });

  const { error } = await supabase.from('ai_email_presets').insert({
    name,
    instructions,
    workspace_id: isUuid(wsRaw) ? wsRaw : null,
  });
  if (error) backTo('ai-email', { error: 'Could not save the email type.' });
  revalidatePath('/settings');
  backTo('ai-email', { ok: 'Email type added.' });
}

export async function deleteEmailPreset(formData: FormData) {
  const supabase = await createClient();
  const id = clean(formData.get('id'), 40);
  if (isUuid(id)) await supabase.from('ai_email_presets').delete().eq('id', id);
  revalidatePath('/settings');
  backTo('ai-email', { ok: 'Email type removed.' });
}

/* -------------------------------------------------------------- Workspaces */

export async function createWorkspace(formData: FormData) {
  const supabase = await createClient();
  const name = clean(formData.get('name'), 80);
  if (!name) backTo('workspaces', { error: 'Give the business a name.' });
  const { error } = await supabase.from('workspaces').insert({
    name,
    color: clean(formData.get('color'), 9) || '#1F3A5F',
    industry: clean(formData.get('industry'), 120),
    description: cleanText(formData.get('description'), 1000),
  });
  if (error) backTo('workspaces', { error: 'Could not create the workspace.' });
  await supabase.from('audit_logs').insert({ action: 'Created workspace', details: name });
  revalidatePath('/', 'layout');
  backTo('workspaces', { ok: `Added ${name}.` });
}

export async function updateWorkspace(formData: FormData) {
  const supabase = await createClient();
  const id = clean(formData.get('id'), 40);
  const name = clean(formData.get('name'), 80);
  if (!isUuid(id) || !name) backTo('workspaces', { error: 'A name is required.' });
  const color = clean(formData.get('color'), 9);
  const { error } = await supabase
    .from('workspaces')
    .update({
      name,
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1F3A5F',
      industry: clean(formData.get('industry'), 120),
      description: cleanText(formData.get('description'), 1000),
      ai_email_instructions: cleanText(formData.get('ai_email_instructions'), 3000),
      signature: cleanText(formData.get('signature'), 1200),
    })
    .eq('id', id);
  if (error) backTo('workspaces', { error: 'Could not save the workspace.' });
  revalidatePath('/', 'layout');
  backTo('workspaces', { ok: 'Saved.' });
}

export async function deleteWorkspace(formData: FormData) {
  const supabase = await createClient();
  const id = clean(formData.get('id'), 40);
  if (!isUuid(id)) backTo('workspaces');
  const { data: ws } = await supabase.from('workspaces').select('id, is_default, name').eq('id', id).maybeSingle();
  if (!ws) backTo('workspaces', { error: 'Workspace not found.' });
  if (ws!.is_default) backTo('workspaces', { error: 'The default workspace cannot be deleted. Rename it instead.' });

  // Move its records to the default workspace so nothing disappears.
  const { data: def } = await supabase.from('workspaces').select('id').eq('is_default', true).limit(1).maybeSingle();
  if (def) {
    for (const t of ['companies', 'contacts', 'opportunities', 'email_threads', 'tasks', 'appointments', 'knowledge_sources', 'ai_conversations']) {
      await supabase.from(t).update({ workspace_id: def.id }).eq('workspace_id', id);
    }
  }
  await supabase.from('workspaces').delete().eq('id', id);
  await supabase.from('audit_logs').insert({ action: 'Deleted workspace', details: ws!.name });
  revalidatePath('/', 'layout');
  backTo('workspaces', { ok: 'Workspace deleted. Its records were moved to the default workspace.' });
}

/* -------------------------------------------------------------------- Gmail */

export async function disconnectGmail() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const admin = createAdminClient();
  await admin.from('email_accounts').delete().eq('user_id', user.id);
  await supabase.from('audit_logs').insert({ action: 'Disconnected Gmail', details: '' });
  revalidatePath('/', 'layout');
  backTo('email', { ok: 'Gmail disconnected. Existing emails stay in Revox.' });
}
