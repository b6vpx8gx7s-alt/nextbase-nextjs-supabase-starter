import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

export type UserContext = {
  userId: string;
  businessId: string;
  employeeId: string | null;
  role: 'owner' | 'employee';
};

const cookieDomain = process.env.NODE_ENV === 'production' ? '.roda.ink' : undefined;

export async function createGymClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    const missing = [!url && 'NEXT_PUBLIC_SUPABASE_URL', !key && 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']
      .filter(Boolean)
      .join(', ');
    throw new Error(`[gym/_helpers] Missing env vars: ${missing}`);
  }

  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, {
              ...options,
              ...(cookieDomain ? { domain: cookieDomain } : {}),
            })
          );
        } catch {
          // In Server Components cookies are read-only; middleware handles refresh.
        }
      },
    },
  });
}

// Service-role client for server-side mutations — bypasses RLS.
// Only use after validating identity with getClientAndContext().
export function createGymAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('[gym/_helpers] Missing SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * Valida al usuario con Supabase sin riesgo de borrar la sesión.
 *
 * Si el access token venció, getUser() renueva con el refresh token. Cuando
 * varias peticiones llegan a la vez (la ficha del cliente dispara ~10 en
 * paralelo), solo una gana la renovación; las demás reciben
 * "refresh_token_already_used" y supabase-ssr intenta BORRAR las cookies, lo
 * que cerraba la sesión del usuario. Aquí las cookies nuevas solo se escriben
 * si la validación fue exitosa; si falló, no se toca nada.
 */
export async function getVerifiedUser() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('[gym/_helpers] Missing Supabase env vars');

  const cookieStore = await cookies();
  const pending: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        pending.push(...(cookiesToSet as typeof pending));
      },
    },
  });

  const { data, error } = await supabase.auth.getUser();
  const user = error ? null : data.user;
  if (user && pending.length) {
    try {
      for (const { name, value, options } of pending) {
        cookieStore.set(name, value, { ...options, ...(cookieDomain ? { domain: cookieDomain } : {}) });
      }
    } catch {
      // Server Component: cookies de solo lectura; el middleware se encarga.
    }
  }
  return { supabase, user, error };
}

export async function getClientAndContext() {
  const { supabase, user, error: authError } = await getVerifiedUser();

  if (authError) {
    console.error('[gym/_helpers] auth.getUser error:', authError.message);
    return { supabase, ctx: null } as const;
  }

  if (!user) return { supabase, ctx: null } as const;

  const [profileRes, employeeRes] = await Promise.all([
    supabase.from('profiles').select('business_id').eq('user_id', user.id).maybeSingle(),
    supabase.from('employee_auth').select('employee_id').eq('user_id', user.id).maybeSingle(),
  ]);

  if (profileRes.error) {
    console.error('[gym/_helpers] profiles query error:', profileRes.error.message, profileRes.error.code);
  }

  if (!profileRes.data?.business_id) {
    console.error('[gym/_helpers] No business_id for user:', user.id);
    return { supabase, ctx: null } as const;
  }

  const employeeId: string | null = employeeRes.data?.employee_id ?? null;
  const ctx: UserContext = {
    userId: user.id,
    businessId: profileRes.data.business_id,
    employeeId,
    role: employeeId ? 'employee' : 'owner',
  };

  return { supabase, ctx };
}
