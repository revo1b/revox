import type { User } from '@supabase/supabase-js';

export type UserProfile = {
  user_id: string;
  full_name: string | null;
  job_title: string | null;
  company_name: string | null;
  work_email: string | null;
  work_phone: string | null;
  mobile_phone: string | null;
  whatsapp: string | null;
  location: string | null;
  timezone: string | null;
  languages: string | null;
  bio: string | null;
  expertise: string | null;
  education: string | null;
  linkedin_url: string | null;
  website_url: string | null;
  signature: string | null;
};

export async function getUserProfile(supabase: any, userId: string): Promise<UserProfile | null> {
  const { data } = await supabase.from('user_profiles').select('*').eq('user_id', userId).maybeSingle();
  return (data as UserProfile) ?? null;
}

export function displayNameOf(user: User | null, profile: UserProfile | null): string {
  return (
    profile?.full_name ||
    (user?.user_metadata?.full_name as string) ||
    user?.email?.split('@')[0] ||
    'Me'
  );
}

/** Default signature built from the profile, used when the owner has not written one. */
export function defaultSignature(profile: UserProfile | null, fallbackName: string): string {
  const lines = [
    profile?.full_name || fallbackName,
    [profile?.job_title, profile?.company_name].filter(Boolean).join(', '),
    profile?.mobile_phone || profile?.work_phone || '',
    profile?.work_email || '',
    profile?.website_url || '',
  ].filter(Boolean);
  return lines.join('\n');
}
