import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Parse the access token expiry from the Supabase auth cookie without a
// network call. Returns null if the cookie is missing or unparseable.
function getAccessTokenExp(request: NextRequest): number | null {
  // La cookie puede venir entera (sb-<ref>-auth-token) o partida en trozos
  // (sb-<ref>-auth-token.0, .1, …) y con prefijo "base64-" (supabase-ssr ≥0.5).
  const all = request.cookies.getAll();
  const base = all.find((c) => /^sb-[^-]+-auth-token$/.test(c.name));
  let raw = base?.value ?? '';
  if (!raw) {
    const chunks = all
      .filter((c) => /^sb-[^-]+-auth-token\.\d+$/.test(c.name))
      .sort((x, y) => Number(x.name.split('.').pop()) - Number(y.name.split('.').pop()));
    raw = chunks.map((c) => c.value).join('');
  }
  if (!raw) return null;
  try {
    let text = decodeURIComponent(raw);
    if (text.startsWith('base64-')) {
      const b64 = text.slice(7).replace(/-/g, '+').replace(/_/g, '/');
      text = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    }
    const parsed = JSON.parse(text);
    // Cookie value is either {access_token, ...} or [[key, {access_token, ...}], ...]
    const at: string | undefined = Array.isArray(parsed)
      ? parsed?.[0]?.[1]?.access_token
      : parsed?.access_token;
    if (!at) return null;
    const payload = at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload + '='.repeat((4 - (payload.length % 4)) % 4)));
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
}

function isPrefetch(request: NextRequest) {
  return (
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch' ||
    (request.headers.get('sec-purpose') ?? '').includes('prefetch')
  );
}

export async function updateSession(request: NextRequest) {
  // Los prefetch de <Link> (Next los dispara en paralelo para cada tarjeta de
  // cliente) no deben renovar el token: competían entre sí y los perdedores
  // borraban la sesión ("refresh_token_already_used").
  if (isPrefetch(request)) return NextResponse.next({ request });

  // Las cookies que quiera escribir Supabase se guardan aquí y solo se aplican
  // si la validación salió bien. Así un error de renovación nunca borra una
  // sesión válida que otra petición acaba de renovar.
  const pending: { name: string; value: string; options: Record<string, unknown> }[] = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          pending.push(...(cookiesToSet as typeof pending));
        },
      },
      cookieOptions: {
        domain: '.roda.ink',
        path: '/',
        sameSite: 'lax',
        secure: true,
      },
    }
  );

  const applyPending = () => {
    if (!pending.length) return NextResponse.next({ request });
    pending.forEach(({ name, value }) => request.cookies.set(name, value));
    const res = NextResponse.next({ request });
    pending.forEach(({ name, value, options }) => res.cookies.set(name, value, { ...options, domain: '.roda.ink' }));
    return res;
  };

  const pathname = request.nextUrl.pathname;
  const isProtected =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/clientes') ||
    pathname.startsWith('/tecnica') ||
    (pathname.startsWith('/portal') && pathname !== '/portal/complete-invite');

  const loginRedirect = () => {
    if (process.env.NODE_ENV === 'production') {
      const loginUrl = new URL('https://www.roda.ink/login');
      loginUrl.searchParams.set('next', request.nextUrl.href);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.redirect(new URL('/login', request.url));
  };

  // Only call getUser() (hits Supabase API + may rotate refresh token) when
  // the access token is actually expired or within 10 s of expiry.
  const exp = getAccessTokenExp(request);
  const tokenExpired = !exp || exp < (Date.now() / 1000) + 10;

  if (tokenExpired) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    // Otra petición ya renovó este token: no tocar cookies (las nuevas vienen
    // en la respuesta de esa otra petición).
    // Si es una página protegida, esta sesión ya no se puede renovar desde
    // aquí: mandamos a www.roda.ink/login?next=…, que si allí sigue habiendo
    // sesión hace el traspaso automático (/auth/sso) con tokens frescos.
    if (authError?.code === 'refresh_token_already_used') {
      return isProtected ? loginRedirect() : NextResponse.next({ request });
    }

    // Refresh token inexistente/revocado: limpiar cookies y pedir login.
    if (authError?.code === 'refresh_token_not_found') {
      const loginUrl = process.env.NODE_ENV === 'production'
        ? new URL('https://www.roda.ink/login')
        : new URL('/login', request.url);
      if (process.env.NODE_ENV === 'production' && isProtected) loginUrl.searchParams.set('next', request.nextUrl.href);
      const res = NextResponse.redirect(loginUrl);
      request.cookies.getAll()
        .filter(({ name }) => name.startsWith('sb-'))
        .forEach(({ name }) => {
          res.cookies.set(name, '', { maxAge: 0, path: '/' });
          res.cookies.set(name, '', { maxAge: 0, path: '/', domain: '.roda.ink' });
        });
      return res;
    }

    if (!user && isProtected) return loginRedirect();
    return applyPending();
  }

  // Token vigente: leer la sesión de la cookie, sin red y sin carreras.
  const { data: { session } } = await supabase.auth.getSession();
  if (!session && isProtected) return loginRedirect();
  return applyPending();
}
