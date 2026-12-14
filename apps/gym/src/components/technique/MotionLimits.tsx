'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ShieldAlert, Plus, Trash2, X, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { ClientLimit, Joint } from '@/lib/technique/types';
import { JOINT_LABEL, LIMIT_DEFAULTS, LIMIT_KIND_LABEL, limitHuman } from '@/lib/technique/types';
import { AngleDiagram } from './AngleDiagram';

interface Template { key: string; name: string }

const JOINTS: Joint[] = ['knee', 'hip', 'elbow', 'shoulder', 'torso', 'ankle'];

const EMPTY = {
  joint: 'knee' as Joint,
  limit_kind: 'min_angle' as ClientLimit['limit_kind'],
  angle: '90',
  warn_angle: '95',
  severity: 'alto' as ClientLimit['severity'],
  applies_to: 'todos' as ClientLimit['applies_to'],
  templates: [] as string[],
  motivo: '',
};

export function MotionLimits({ clientId }: { clientId: string }) {
  const [limits, setLimits] = useState<ClientLimit[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/gym/technique/limits?client_id=${clientId}`)
      .then((r) => (r.ok ? r.json() : { limits: [], templates: [] }))
      .then((d: { limits: ClientLimit[]; templates: Template[] }) => {
        setLimits(d.limits ?? []);
        setTemplates(d.templates ?? []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [clientId]);

  const tplName = (k: string) => templates.find((t) => t.key === k)?.name ?? k;

  async function submit() {
    if (!form) return;
    setSaving(true);
    try {
      const res = await fetch('/api/gym/technique/limits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          joint: form.joint,
          limit_kind: form.limit_kind,
          angle: Number(form.angle),
          warn_angle: form.warn_angle === '' ? null : Number(form.warn_angle),
          severity: form.severity,
          applies_to: form.applies_to,
          templates: form.templates,
          motivo: form.motivo,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Error');
      setLimits((p) => [...p, data.limit]);
      setForm(null);
      toast.success('Límite guardado');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(l: ClientLimit) {
    const res = await fetch(`/api/gym/technique/limits/${l.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !l.active }),
    });
    if (res.ok) {
      const { limit } = await res.json();
      setLimits((p) => p.map((x) => (x.id === l.id ? limit : x)));
    } else toast.error('No se pudo actualizar');
  }

  async function remove(l: ClientLimit) {
    if (!confirm('¿Quitar este límite?')) return;
    const res = await fetch(`/api/gym/technique/limits/${l.id}`, { method: 'DELETE' });
    if (res.ok) setLimits((p) => p.filter((x) => x.id !== l.id));
    else toast.error('No se pudo quitar');
  }

  const isMin = form?.limit_kind === 'min_angle';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-5 w-5" /> Límites de movimiento
            </CardTitle>
            <CardDescription>
              Ángulos que el cliente no debe pasar. El análisis por video le avisa en vivo y te alerta si los supera.
            </CardDescription>
          </div>
          {!form && (
            <button type="button" onClick={() => setForm({ ...EMPTY })} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted">
              <Plus className="h-4 w-4" /> Agregar
            </button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : !limits.length && !form ? (
          <p className="text-sm text-muted-foreground">Sin límites. Ejemplo: rodilla, no cerrar por debajo de 90° por lesión.</p>
        ) : (
          <ul className="space-y-2">
            {limits.map((l) => (
              <li key={l.id} className={`flex items-start justify-between gap-3 rounded-lg border p-3 ${!l.active ? 'opacity-50' : ''}`}>
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    <span className={`mr-2 inline-block h-2 w-2 rounded-full ${l.severity === 'alto' ? 'bg-red-500' : 'bg-amber-500'}`} />
                    {limitHuman({ ...l, angle: Number(l.angle) })}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {l.warn_angle != null && `Aviso desde ${Number(l.warn_angle)}° · `}
                    {l.severity === 'alto' ? 'Nivel alto' : 'Advertencia'} ·{' '}
                    {l.applies_to === 'todos' ? 'Todos los ejercicios' : l.applies_to === 'plantillas' ? l.templates.map(tplName).join(', ') : `${l.exercise_ids.length} ejercicio(s)`}
                    {l.motivo && ` · ${l.motivo}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => toggleActive(l)} className="rounded-md px-2 py-1 text-xs hover:bg-muted">
                    {l.active ? 'Pausar' : 'Activar'}
                  </button>
                  <button type="button" onClick={() => remove(l)} className="rounded-md p-1.5 text-destructive hover:bg-muted" aria-label="Quitar límite">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {form && (
          <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Nuevo límite</p>
              <button type="button" onClick={() => setForm(null)} className="rounded-md p-1 hover:bg-muted" aria-label="Cancelar">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-muted-foreground">
                Articulación
                <select
                  value={form.joint}
                  onChange={(e) => {
                    const joint = e.target.value as Joint;
                    const d = LIMIT_DEFAULTS[joint];
                    setForm({ ...form, joint, limit_kind: d.limit_kind, angle: String(d.angle), warn_angle: String(d.warn) });
                  }} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground">
                  {JOINTS.map((j) => <option key={j} value={j}>{JOINT_LABEL[j]}</option>)}
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Tipo de límite
                <select value={form.limit_kind} onChange={(e) => setForm({ ...form, limit_kind: e.target.value as ClientLimit['limit_kind'] })} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground">
                  <option value="min_angle">{LIMIT_KIND_LABEL[form.joint].min_angle}</option>
                  <option value="max_angle">{LIMIT_KIND_LABEL[form.joint].max_angle}</option>
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Límite (°)
                <input type="number" inputMode="numeric" min={1} max={200} value={form.angle} onChange={(e) => setForm({ ...form, angle: e.target.value })} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground" />
              </label>
              <label className="text-xs text-muted-foreground">
                Aviso previo (°) <span className="font-normal">— opcional</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={200}
                  placeholder={form.angle ? `Ej. ${Number(form.angle) + (isMin ? 5 : -5)}` : ''}
                  value={form.warn_angle}
                  onChange={(e) => setForm({ ...form, warn_angle: e.target.value })}
                  className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                />
              </label>
              <label className="text-xs text-muted-foreground">
                Nivel
                <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as ClientLimit['severity'] })} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground">
                  <option value="alto">Alto (te alerta)</option>
                  <option value="advertencia">Solo advertencia</option>
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Aplica a
                <select value={form.applies_to} onChange={(e) => setForm({ ...form, applies_to: e.target.value as ClientLimit['applies_to'], templates: [] })} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground">
                  <option value="todos">Todos los ejercicios</option>
                  <option value="plantillas">Solo ciertos tipos de ejercicio</option>
                </select>
              </label>
            </div>
            {form.applies_to === 'plantillas' && (
              <div className="flex flex-wrap gap-1.5">
                {templates.map((t) => {
                  const on = form.templates.includes(t.key);
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setForm({ ...form, templates: on ? form.templates.filter((x) => x !== t.key) : [...form.templates, t.key] })}
                      className={`rounded-full border px-2.5 py-1 text-xs ${on ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-muted'}`}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            )}
            <label className="block text-xs text-muted-foreground">
              Motivo <span className="font-normal">— solo lo ven tú y el cliente</span>
              <input value={form.motivo} onChange={(e) => setForm({ ...form, motivo: e.target.value })} placeholder="Ej. lesión de rodilla" maxLength={300} className="mt-1 block min-h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground" />
            </label>
            {form.angle && (
              <AngleDiagram
                joint={form.joint}
                limitKind={form.limit_kind}
                angle={Number(form.angle)}
                warnAngle={form.warn_angle === '' ? null : Number(form.warn_angle)}
              />
            )}
            {form.angle && (
              <p className="text-xs text-muted-foreground">
                El cliente verá: <b>{limitHuman({ joint: form.joint, limit_kind: form.limit_kind, angle: Number(form.angle) })}</b>
              </p>
            )}
            <button type="button" onClick={submit} disabled={saving} className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Guardar límite
            </button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
