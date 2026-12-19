// Shared auth helpers for edge functions. Owned by the integrator — import, do not edit.
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2';
import { HttpError, requireEnv } from './http.ts';

export type AppRole = 'super_admin' | 'ministry_admin' | 'media_manager' | 'events_manager' | 'prayer_team' | 'finance_manager';

let admin: SupabaseClient | null = null;

/**
 * Service-role client: bypasses row-level security. Use only after you have
 * verified who is calling and what they may do. Never return its raw results
 * to a caller without choosing the columns deliberately.
 */
export function adminClient(): SupabaseClient {
  admin ??= createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}

/** The signed-in caller, or null for an anonymous visitor (anon key only). */
export async function getUser(req: Request): Promise<User | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '');
  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY')) return null;
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

export async function requireUser(req: Request): Promise<User> {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'Please sign in to continue.', 'not_signed_in');
  return user;
}

/** The caller must hold at least one of `roles` in public.user_roles. Checked server-side on every call. */
export async function requireRole(req: Request, roles: AppRole[]): Promise<User> {
  const user = await requireUser(req);
  const { data, error } = await adminClient().from('user_roles').select('role').eq('user_id', user.id);
  if (error) throw error;
  const held = (data ?? []).map((r: { role: AppRole }) => r.role);
  if (!held.some((r) => roles.includes(r))) throw new HttpError(403, 'Your account does not have access to this.', 'forbidden');
  return user;
}
