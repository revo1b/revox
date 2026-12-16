'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { WORKSPACE_COOKIE } from '@/lib/workspace';
import { clean, isUuid } from '@/lib/validate';

/** Switches the active business ("all" shows every business together). */
export async function setWorkspace(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  const value = clean(formData.get('workspace'), 40);
  const cookieStore = await cookies();
  const opts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  };

  if (value === 'all') {
    cookieStore.set(WORKSPACE_COOKIE, 'all', opts);
  } else if (isUuid(value)) {
    const { data } = await supabase.from('workspaces').select('id').eq('id', value).maybeSingle();
    if (data) cookieStore.set(WORKSPACE_COOKIE, value, opts);
  }
  revalidatePath('/', 'layout');
}
