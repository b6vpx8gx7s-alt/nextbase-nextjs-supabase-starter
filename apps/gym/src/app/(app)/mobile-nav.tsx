'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { AppSidebarContent } from './app-sidebar-client';

/** Barra superior + menú desplegable para el celular (en escritorio se usa el menú lateral). */
export function MobileNav({ user, services }: { user: User; services: string[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Cierra el menú al navegar a otra página.
  useEffect(() => setOpen(false), [pathname]);

  // Evita que la página de fondo se desplace con el menú abierto.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-sidebar px-4 md:hidden">
        <Link href="/dashboard" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: '#3DD9B0' }}>
            <span style={{ fontFamily: 'Sora, sans-serif', fontWeight: 800, fontSize: '0.6rem', color: '#0F2730' }}>RODA</span>
          </div>
          <span className="text-sm font-bold" style={{ fontFamily: 'Sora, sans-serif', letterSpacing: '-0.02em' }}>
            RODA<span style={{ color: '#3DD9B0' }}>.</span>ink <span className="font-normal text-muted-foreground">Gym</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Abrir menú"
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-md hover:bg-sidebar-accent"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true">
          <button type="button" aria-label="Cerrar menú" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-sidebar shadow-xl">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar menú"
              className="absolute right-2 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-md hover:bg-sidebar-accent"
            >
              <X className="h-5 w-5" />
            </button>
            <AppSidebarContent user={user} services={services} />
          </div>
        </div>
      )}
    </>
  );
}
