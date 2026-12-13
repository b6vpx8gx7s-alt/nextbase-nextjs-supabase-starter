'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

interface Alert {
  id: string;
  client_id: string;
  reps_count: number;
  violations_count: number;
  created_at: string;
  gym_clients: { nombre: string } | null;
  exercises: { nombre: string } | null;
}

// Análisis de técnica con reps fuera de los límites del cliente, pendientes de comentario.
export function TechniqueAlerts({ userRole }: { userRole: 'trainer' | 'client' }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);

  useEffect(() => {
    if (userRole !== 'trainer') return;
    fetch('/api/gym/technique/alerts')
      .then((r) => (r.ok ? r.json() : { alerts: [] }))
      .then((d: { alerts: Alert[] }) => setAlerts(d.alerts ?? []))
      .catch(() => {});
  }, [userRole]);

  if (userRole !== 'trainer' || !alerts.length) return null;

  return (
    <div className="mb-6 overflow-hidden rounded-xl border border-red-200 bg-white dark:bg-card">
      <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-4 py-3 dark:bg-red-950/30">
        <span className="flex items-center gap-2 text-sm font-semibold text-red-800 dark:text-red-200">
          <ShieldAlert className="h-4 w-4" /> Técnica fuera de los límites
        </span>
        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-medium text-white">{alerts.length}</span>
      </div>
      <ul className="divide-y">
        {alerts.map((a) => (
          <li key={a.id}>
            <Link href={`/clientes/${a.client_id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
              <span className="min-w-0">
                <span className="font-medium">{a.gym_clients?.nombre ?? 'Cliente'}</span>
                <span className="text-muted-foreground"> · {a.exercises?.nombre ?? 'ejercicio'}</span>
              </span>
              <span className="shrink-0 text-xs text-red-700 dark:text-red-300">
                {a.violations_count} de {a.reps_count} reps ·{' '}
                {new Date(a.created_at).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-4 py-2 text-xs text-muted-foreground">Desaparecen de aquí cuando le dejas tu comentario al cliente.</p>
    </div>
  );
}
