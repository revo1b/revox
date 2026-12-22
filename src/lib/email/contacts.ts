import { nameFromEmail, normalizeEmail } from '@/lib/validate';

/**
 * Finds a contact by email (case-insensitive) or creates one.
 * Used when you send an email to someone new, or when a new person replies,
 * so every correspondent is automatically recorded with name + email.
 *
 * Works with either the user-session client or the service-role client.
 */
export async function ensureContact(
  supabase: any,
  input: { email: string; name?: string | null; workspaceId?: string | null; source?: string }
): Promise<{ id: string; created: boolean; name: string }> {
  const email = normalizeEmail(input.email);

  const { data: existing } = await supabase
    .from('contacts')
    .select('id, name, workspace_id')
    .ilike('email', email)
    .limit(1)
    .maybeSingle();

  if (existing) {
    // Improve a placeholder name when we now know the real one.
    const realName = (input.name || '').trim();
    if (realName && existing.name === nameFromEmail(email) && realName !== existing.name) {
      await supabase.from('contacts').update({ name: realName }).eq('id', existing.id);
      return { id: existing.id, created: false, name: realName };
    }
    if (!existing.workspace_id && input.workspaceId) {
      await supabase.from('contacts').update({ workspace_id: input.workspaceId }).eq('id', existing.id);
    }
    return { id: existing.id, created: false, name: existing.name };
  }

  const name = (input.name || '').trim() || nameFromEmail(email);
  const { data: created, error } = await supabase
    .from('contacts')
    .insert({
      name,
      email,
      status: 'lead',
      tags: 'auto-created',
      source: input.source || 'email',
      workspace_id: input.workspaceId ?? null,
      last_activity_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (error || !created) throw new Error('Could not create the contact for this email address.');

  await supabase.from('activities').insert({
    contact_id: created.id,
    type: 'lead_created',
    description: `Contact created automatically from email — ${name} <${email}>`,
  });

  return { id: created.id, created: true, name };
}
