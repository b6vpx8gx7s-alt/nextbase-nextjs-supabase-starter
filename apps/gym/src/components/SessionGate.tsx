'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createClient } from '@/supabase-clients/client';

/**
 * Renueva la sesión UNA sola vez en el navegador antes de mostrar la página.
 *
 * Las páginas (p. ej. la ficha del cliente) disparan ~10 llamadas a la API en
 * paralelo. Si el access token estaba vencido, cada llamada intentaba renovarlo
 * en el servidor al mismo tiempo y casi todas fallaban con
 * "refresh_token_already_used" → "Error al cargar el cliente".
 * El cliente de Supabase del navegador serializa la renovación (lock), así que
 * cuando los hijos se montan el token ya está fresco en la cookie compartida.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    // Nunca dejar la página bloqueada: si la renovación tarda, seguimos igual.
    const timer = setTimeout(() => alive && setReady(true), 4000);
    supabase.auth
      .getSession()
      .then(({ data: { session }, error }) => {
        if (!alive) return;
        clearTimeout(timer);
        if (!session || error) {
          const next = encodeURIComponent(window.location.href);
          window.location.href =
            process.env.NODE_ENV === 'production' ? `https://www.roda.ink/login?next=${next}` : '/login';
          return;
        }
        setReady(true);
      })
      .catch(() => alive && setReady(true));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  if (!ready) {
    return <div className="p-6 text-center text-sm text-muted-foreground">Cargando…</div>;
  }
  return <>{children}</>;
}
