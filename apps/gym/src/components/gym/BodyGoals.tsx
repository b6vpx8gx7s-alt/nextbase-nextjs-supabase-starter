'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Target, Plus, X, Trash2, Pencil } from 'lucide-react';
import toast from 'react-hot-toast';

interface BodyGoal {
  id: string;
  measurement_type: string;
  target_value: number;
  target_date: string | null;
  current_value: number | null;
  created_at: string;
}

const MEASUREMENT_OPTIONS = [
  { value: 'peso',                       label: 'Peso',          unit: 'kg'    },
  { value: 'imc',                        label: 'IMC',           unit: 'kg/m²' },
  { value: 'circunferencia_cintura',     label: 'Cintura',       unit: 'cm'    },
  { value: 'circunferencia_cadera',      label: 'Cadera',        unit: 'cm'    },
  { value: 'circunferencia_pecho',       label: 'Pecho',         unit: 'cm'    },
  { value: 'circunferencia_brazo',       label: 'Brazo',         unit: 'cm'    },
  { value: 'circunferencia_muslo',       label: 'Muslo',         unit: 'cm'    },
  { value: 'circunferencia_pantorrilla', label: 'Pantorrilla',   unit: 'cm'    },
  { value: 'circunferencia_cuello',      label: 'Cuello',        unit: 'cm'    },
  { value: 'circunferencia_hombro',      label: 'Hombro',        unit: 'cm'    },
  { value: 'altura',                     label: 'Estatura',      unit: 'cm'    },
];

function getOption(type: string) {
  return MEASUREMENT_OPTIONS.find(o => o.value === type) ?? { label: type, unit: '' };
}

function ProgressBar({ current, target }: { current: number; target: number }) {
  const goingDown = target < current;
  let pct: number;
  if (goingDown) {
    pct = target > 0 && current > 0 ? Math.min(100, Math.max(0, (target / current) * 100)) : 0;
  } else {
    pct = target > 0 ? Math.min(100, Math.max(0, (current / target) * 100)) : 0;
  }
  if (isNaN(pct)) pct = 0;
  const color = pct >= 100 ? '#10B981' : pct >= 60 ? '#3B82F6' : '#F59E0B';
  return (
    <div className="mt-2">
      <div className="flex justify-between text-xs text-muted-foreground mb-1">
        <span>Actual: <strong className="text-foreground">{current}</strong></span>
        <span>{Math.round(pct)}%</span>
        <span>Meta: <strong className="text-foreground">{target}</strong></span>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-2 rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  );
}

export function BodyGoals({ clientId }: { clientId: string }) {
  const [goals, setGoals] = useState<BodyGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [measureType, setMeasureType] = useState(MEASUREMENT_OPTIONS[0].value);
  const [targetValue, setTargetValue] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/gym/body-goals?client_id=${clientId}`)
      .then(r => r.ok ? r.json() : { goals: [] })
      .then(d => setGoals(d.goals ?? []))
      .catch(() => toast.error('Error al cargar metas'))
      .finally(() => setLoading(false));
  }, [clientId]);

  const usedTypes = new Set(goals.map(g => g.measurement_type));
  const availableOptions = MEASUREMENT_OPTIONS.filter(o => !usedTypes.has(o.value));

  function openModal() {
    setEditingId(null);
    setMeasureType(availableOptions[0]?.value ?? MEASUREMENT_OPTIONS[0].value);
    setTargetValue('');
    setTargetDate('');
    setOpen(true);
  }

  function openEdit(goal: BodyGoal) {
    setEditingId(goal.id);
    setMeasureType(goal.measurement_type);
    setTargetValue(String(Number(goal.target_value)));
    setTargetDate(goal.target_date ?? '');
    setOpen(true);
  }

  async function handleSave() {
    if (!targetValue || isNaN(parseFloat(targetValue))) {
      toast.error('Ingresa un valor válido');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/gym/body-goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          measurement_type: measureType,
          target_value: parseFloat(targetValue),
          target_date: targetDate || null,
        }),
      });
      if (!res.ok) { const { error } = await res.json(); throw new Error(error); }
      const { goal } = await res.json();
      setGoals(prev => {
        const without = prev.filter(g => g.measurement_type !== goal.measurement_type);
        return [...without, goal].sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
      toast.success(editingId ? 'Meta actualizada' : 'Meta guardada');
      setOpen(false);
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeleting(id);
    try {
      const res = await fetch(`/api/gym/body-goals/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error al eliminar');
      setGoals(prev => prev.filter(g => g.id !== id));
      toast.success('Meta eliminada');
    } catch {
      toast.error('Error al eliminar');
    } finally {
      setDeleting(null);
    }
  }

  const selectedOption = getOption(measureType);

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4" />
              Metas corporales
            </CardTitle>
            {availableOptions.length > 0 && (
              <Button variant="outline" size="sm" onClick={openModal}>
                <Plus className="h-4 w-4 mr-1" />
                Agregar meta
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : goals.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 gap-2 text-center">
              <Target className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Sin metas corporales definidas</p>
              <p className="text-xs text-muted-foreground">Agrega metas numéricas para hacer seguimiento del progreso</p>
            </div>
          ) : (
            <div className="space-y-4">
              {goals.map(goal => {
                const opt = getOption(goal.measurement_type);
                const currentNum = goal.current_value !== null ? Number(goal.current_value) : null;
                const targetNum = Number(goal.target_value);
                const reached = currentNum !== null && !isNaN(currentNum) && !isNaN(targetNum) && (
                  targetNum <= currentNum
                    ? currentNum <= targetNum
                    : currentNum >= targetNum
                );
                const delta = currentNum !== null && !isNaN(currentNum) && !isNaN(targetNum)
                  ? parseFloat((currentNum - targetNum).toFixed(1))
                  : null;
                return (
                  <div key={goal.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{opt.label}</p>
                        {goal.target_date && (
                          <p className="text-xs text-muted-foreground">
                            Fecha límite: {new Date(goal.target_date + 'T00:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {reached && (
                          <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">¡Meta alcanzada!</span>
                        )}
                        <button
                          onClick={() => openEdit(goal)}
                          className="text-muted-foreground hover:text-primary transition-colors"
                          title="Editar meta"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(goal.id)}
                          disabled={deleting === goal.id}
                          className="text-muted-foreground hover:text-destructive transition-colors"
                          title="Eliminar meta"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {currentNum !== null && !isNaN(currentNum) ? (
                      <>
                        <ProgressBar current={currentNum} target={targetNum} />
                        {delta !== null && (
                          <p className="text-xs text-muted-foreground mt-1">
                            {Math.abs(delta)} {opt.unit} {delta > 0 ? 'por encima' : delta < 0 ? 'por debajo' : 'en la meta'} de la meta
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-2">
                        Meta: <strong>{targetNum} {opt.unit}</strong> · Sin medición registrada aún
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-lg border bg-background shadow-xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-base font-semibold">{editingId ? 'Editar meta corporal' : 'Nueva meta corporal'}</h2>
              <button onClick={() => { setOpen(false); setEditingId(null); }} className="rounded p-1 hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Medición
                </label>
                <select
                  value={measureType}
                  onChange={e => setMeasureType(e.target.value)}
                  disabled={!!editingId}
                  className="w-full rounded border px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60"
                >
                  {(editingId
                    ? MEASUREMENT_OPTIONS.filter(o => o.value === measureType)
                    : availableOptions
                  ).map(o => (
                    <option key={o.value} value={o.value}>{o.label} ({o.unit})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Valor objetivo ({selectedOption.unit})
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={targetValue}
                  onChange={e => setTargetValue(e.target.value)}
                  placeholder={selectedOption.unit === 'kg' ? '70' : selectedOption.unit === 'cm' ? '80' : '24'}
                  autoFocus
                  className="w-full rounded border px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Fecha límite (opcional)
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={e => setTargetDate(e.target.value)}
                  className="w-full rounded border px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t px-5 py-4">
              <Button variant="outline" size="sm" onClick={() => { setOpen(false); setEditingId(null); }} disabled={saving}>
                Cancelar
              </Button>
              <Button size="sm" onClick={handleSave} disabled={saving || !targetValue}>
                {saving ? 'Guardando…' : 'Guardar meta'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
