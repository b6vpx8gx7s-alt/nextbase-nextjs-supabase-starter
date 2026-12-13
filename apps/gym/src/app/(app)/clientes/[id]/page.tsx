'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GenerateRoutineButton } from '@/components/fisio/GenerateRoutineButton';
import { ManualRoutineBuilder } from '@/components/fisio/ManualRoutineBuilder';
import { RoutineView } from '@/components/fisio/RoutineView';
import { ClinicalHistory } from '@/components/fisio/ClinicalHistory';
import { PatientGoals } from '@/components/fisio/PatientGoals';
import { ClientTrainingHistory } from '@/components/gym/ClientTrainingHistory';
import { ClientProgressPhotos } from '@/components/gym/ClientProgressPhotos';
import { BodyGoals } from '@/components/gym/BodyGoals';
import { LimitationSuggestions } from '@/components/LimitationSuggestions';
import { MotionLimits } from '@/components/technique/MotionLimits';
import { TechniqueHistory } from '@/components/technique/TechniqueHistory';
import type { GymClient, PhysioRoutine } from '@/lib/fisio-types';
import { ChevronLeft, Activity } from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';

interface ClientDetail {
  client: GymClient;
  routines: PhysioRoutine[];
}

const nivelColor: Record<string, string> = {
  novato: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
  intermedio: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
  avanzado: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
};

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeRoutine, setActiveRoutine] = useState<PhysioRoutine | null>(null);

  useEffect(() => {
    fetch(`/api/gym/clients/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.statusText)))
      .then((d: ClientDetail) => {
        setDetail(d);
        setActiveRoutine(d.routines[0] ?? null);
      })
      .catch(() => toast.error('Error al cargar el cliente'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleDelete = async () => {
    if (!confirm('¿Eliminar este cliente? Esta acción no se puede deshacer.')) return;
    const res = await fetch(`/api/gym/clients/${id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.success('Cliente eliminado');
      router.push('/dashboard');
    } else {
      toast.error('Error al eliminar');
    }
  };

  if (loading) {
    return (
      <div className="p-6 text-center text-muted-foreground">Cargando cliente…</div>
    );
  }

  if (!detail) {
    return (
      <div className="p-6 text-center">
        <p className="text-muted-foreground">Cliente no encontrado.</p>
        <Link href="/dashboard" className="text-sm text-primary mt-2 inline-block">
          Volver al dashboard
        </Link>
      </div>
    );
  }

  const { client, routines } = detail;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Back */}
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ChevronLeft className="h-4 w-4" />
        Volver al dashboard
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{client.nombre}</h1>
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${nivelColor[client.nivel_entrenamiento] ?? ''}`}>
              {client.nivel_entrenamiento}
            </span>
            {client.objetivo_principal && (
              <Badge variant="outline" className="text-xs">
                {client.objetivo_principal.replace(/_/g, ' ')}
              </Badge>
            )}
            <span className="text-xs text-muted-foreground">
              {client.dias_disponibles.length} día{client.dias_disponibles.length !== 1 ? 's' : ''}/semana
            </span>
          </div>
          {(client.email || client.telefono) && (
            <p className="text-sm text-muted-foreground mt-1">
              {client.email}{client.email && client.telefono ? ' · ' : ''}{client.telefono}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={handleDelete} className="text-destructive hover:text-destructive shrink-0">
          Eliminar
        </Button>
      </div>

      {/* Información de salud enviada por el cliente */}
      {(client.problema_cardiovascular || client.lesion_actual || client.notas) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Información de salud</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {client.problema_cardiovascular && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">🩺 Patologías</p>
                <p className="text-sm whitespace-pre-wrap">{client.problema_cardiovascular}</p>
              </div>
            )}
            {client.notas && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">⚠️ Contraindicaciones</p>
                <p className="text-sm whitespace-pre-wrap">{client.notas}</p>
              </div>
            )}
            {client.lesion_actual && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">🦴 Limitaciones de movimiento</p>
                <p className="text-sm whitespace-pre-wrap">{client.lesion_actual}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Sugerencias de limitaciones detectadas por IA */}
      <LimitationSuggestions clientId={id} userRole="trainer" />

      {/* Límites de movimiento para el análisis de técnica por video */}
      <MotionLimits clientId={id} />

      {/* Mediciones */}
      <ClinicalHistory clientId={id} />

      {/* Metas corporales */}
      <BodyGoals clientId={id} />

      {/* Objetivos */}
      <PatientGoals clientId={id} />

      {/* Plan actual */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Activity className="h-5 w-5" />
                Plan de ejercicios
              </CardTitle>
              {activeRoutine ? (
                <CardDescription>
                  Semana {activeRoutine.semana}/{activeRoutine.year} · generado el{' '}
                  {new Date(activeRoutine.generated_at).toLocaleDateString('es-CL')}
                </CardDescription>
              ) : (
                <CardDescription>Sin plan generado aún</CardDescription>
              )}
            </div>
            <div className="flex gap-2 flex-wrap">
              {activeRoutine && (
                <ManualRoutineBuilder
                  mode="edit"
                  clientId={id}
                  clientDiasDisponibles={client.dias_disponibles}
                  existingRoutine={activeRoutine}
                  onUpdated={(r) => {
                    setActiveRoutine(r);
                    setDetail((prev) =>
                      prev
                        ? { ...prev, routines: prev.routines.map((x) => (x.id === r.id ? r : x)) }
                        : prev
                    );
                  }}
                />
              )}
              <ManualRoutineBuilder
                clientId={id}
                clientDiasDisponibles={client.dias_disponibles}
                onCreated={(r) => {
                  setActiveRoutine(r);
                  setDetail((prev) =>
                    prev ? { ...prev, routines: [r, ...prev.routines] } : prev
                  );
                }}
              />
              <GenerateRoutineButton
                clientId={id}
                onGenerated={(r) => {
                  setActiveRoutine(r);
                  setDetail((prev) =>
                    prev ? { ...prev, routines: [r, ...prev.routines] } : prev
                  );
                }}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {activeRoutine ? (
            <>
              {routines.length > 1 && (
                <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                  {routines.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setActiveRoutine(r)}
                      className={`shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors
                        ${r.id === activeRoutine.id
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'hover:bg-muted'
                        }`}
                    >
                      S{r.semana}/{r.year}
                    </button>
                  ))}
                </div>
              )}
              <RoutineView routine={activeRoutine} />
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
              <Activity className="h-10 w-10 text-muted-foreground" />
              <p className="font-medium">Sin plan de ejercicios</p>
              <p className="text-sm text-muted-foreground">
                Genera un plan personalizado con IA basado en el perfil del cliente.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Fotos de progreso del cliente */}
      <ClientProgressPhotos clientId={id} />

      {/* Historial de entrenamiento registrado por el cliente */}
      <ClientTrainingHistory clientId={id} />

      {/* Análisis de técnica por video */}
      <TechniqueHistory
        role="trainer"
        clientId={id}
        routineExercises={
          activeRoutine
            ? [...new Map(activeRoutine.routine_data.dias.flatMap((d) => d.ejercicios).map((e) => [e.exercise_id, { id: e.exercise_id, nombre: e.nombre }])).values()]
            : []
        }
      />
    </div>
  );
}
