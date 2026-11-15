'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ImagePlus, Trash2, Upload, Bell, ChevronDown } from 'lucide-react';
import toast from 'react-hot-toast';

interface ReferencePhoto {
  id: string;
  gender: 'masculino' | 'femenino';
  photo_url: string;
  caption: string | null;
  display_order: number;
}

type Gender = 'masculino' | 'femenino';

const GENDERS: { key: Gender; label: string; icon: string }[] = [
  { key: 'masculino', label: 'Hombres', icon: '👨' },
  { key: 'femenino',  label: 'Mujeres',  icon: '👩' },
];

function Accordion({
  title,
  description,
  icon,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border bg-card shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-muted-foreground shrink-0">{icon}</span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold">{title}</p>
              {badge && (
                <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{badge}</span>
              )}
            </div>
            {!open && (
              <p className="text-xs text-muted-foreground truncate mt-0.5">{description}</p>
            )}
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="border-t px-5 py-5">
          <p className="text-sm text-muted-foreground mb-5">{description}</p>
          {children}
        </div>
      )}
    </div>
  );
}

export default function ConfiguracionPage() {
  const [photos, setPhotos] = useState<ReferencePhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<Gender | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingGenderRef = useRef<Gender | null>(null);

  const [inactivityDays, setInactivityDays] = useState(30);
  const [inactivityDraft, setInactivityDraft] = useState('30');
  const [savingAlert, setSavingAlert] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch('/api/gym/reference-photos').then(r => r.json()),
      fetch('/api/gym/settings').then(r => r.json()),
    ])
      .then(([photosData, settingsData]) => {
        setPhotos(photosData.photos ?? []);
        const days = settingsData.gym_inactivity_alert_days ?? 30;
        setInactivityDays(days);
        setInactivityDraft(String(days));
      })
      .catch(() => toast.error('Error al cargar configuración'))
      .finally(() => setLoading(false));
  }, []);

  async function handleSaveAlert() {
    const days = parseInt(inactivityDraft);
    if (isNaN(days) || days < 1 || days > 365) {
      toast.error('Ingresa un valor entre 1 y 365 días');
      return;
    }
    setSavingAlert(true);
    try {
      const res = await fetch('/api/gym/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gym_inactivity_alert_days: days }),
      });
      if (!res.ok) { const { error } = await res.json(); throw new Error(error); }
      setInactivityDays(days);
      toast.success('Configuración guardada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingAlert(false);
    }
  }

  function triggerUpload(gender: Gender) {
    pendingGenderRef.current = gender;
    setCaptionDraft('');
    fileInputRef.current?.click();
  }

  async function compressImage(file: File): Promise<File> {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        const maxDim = 1400;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round(height * maxDim / width); width = maxDim; }
          else { width = Math.round(width * maxDim / height); height = maxDim; }
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => resolve(blob ? new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }) : file),
          'image/jpeg', 0.85,
        );
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const gender = pendingGenderRef.current;
    if (!file || !gender) return;
    e.target.value = '';

    setUploading(gender);
    try {
      const compressed = await compressImage(file);
      const fd = new FormData();
      fd.append('file', compressed);
      fd.append('gender', gender);
      if (captionDraft.trim()) fd.append('caption', captionDraft.trim());

      const res = await fetch('/api/gym/reference-photos', { method: 'POST', body: fd });
      if (!res.ok) { const { error } = await res.json(); throw new Error(error); }
      const { photo } = await res.json();
      setPhotos(prev => [...prev, photo]);
      toast.success('Foto agregada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al subir');
    } finally {
      setUploading(null);
      pendingGenderRef.current = null;
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('¿Eliminar esta foto de referencia?')) return;
    try {
      const res = await fetch(`/api/gym/reference-photos/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error al eliminar');
      setPhotos(prev => prev.filter(p => p.id !== id));
      toast.success('Foto eliminada');
    } catch {
      toast.error('Error al eliminar');
    }
  }

  const totalPhotos = photos.length;

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
        <p className="text-muted-foreground text-sm mt-1">Personaliza la experiencia de tus clientes</p>
      </div>

      {/* Fotos de referencia */}
      <Accordion
        title="Fotos de referencia para medidas"
        description="Sube fotos que muestren cómo deben tomarse las fotos corporales tus clientes. Se muestran en su app según su género. Máx. 10 MB por foto."
        icon={<ImagePlus className="h-5 w-5" />}
        badge={totalPhotos > 0 ? `${totalPhotos} foto${totalPhotos !== 1 ? 's' : ''}` : undefined}
      >
        {loading ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <div className="space-y-6">
            {GENDERS.map(({ key, label, icon }) => {
              const genderPhotos = photos.filter(p => p.gender === key);
              return (
                <div key={key}>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm font-semibold flex items-center gap-2">
                      <span>{icon}</span> {label}
                      <span className="text-xs font-normal text-muted-foreground">({genderPhotos.length} foto{genderPhotos.length !== 1 ? 's' : ''})</span>
                    </p>
                    <Button size="sm" variant="outline" onClick={() => triggerUpload(key)} disabled={uploading === key}>
                      {uploading === key ? (
                        <><span className="animate-spin mr-1">⏳</span>Subiendo…</>
                      ) : (
                        <><Upload className="h-3.5 w-3.5 mr-1" />Agregar foto</>
                      )}
                    </Button>
                  </div>

                  {genderPhotos.length === 0 ? (
                    <div
                      className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:bg-muted/30 transition-colors"
                      onClick={() => triggerUpload(key)}
                    >
                      <ImagePlus className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">Sin fotos de referencia para {label.toLowerCase()}</p>
                      <p className="text-xs text-muted-foreground mt-1">Haz clic para subir la primera</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {genderPhotos.map(photo => (
                        <div key={photo.id} className="relative group rounded-lg overflow-hidden border bg-muted aspect-[3/4]">
                          <img src={photo.photo_url} alt={photo.caption ?? 'Referencia'} className="w-full h-full object-cover" />
                          {photo.caption && (
                            <div className="absolute bottom-0 inset-x-0 bg-black/60 px-2 py-1">
                              <p className="text-white text-xs truncate">{photo.caption}</p>
                            </div>
                          )}
                          <button
                            onClick={() => handleDelete(photo.id)}
                            className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 hover:bg-red-600 text-white rounded-full p-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() => triggerUpload(key)}
                        className="border-2 border-dashed rounded-lg aspect-[3/4] flex flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-muted/30 transition-colors"
                      >
                        <ImagePlus className="h-6 w-6" />
                        <span className="text-xs">Agregar</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Accordion>

      {/* Alertas */}
      <Accordion
        title="Alertas de inactividad"
        description="Recibirás un email cuando un cliente lleve más de los días configurados sin enviar medidas."
        icon={<Bell className="h-5 w-5" />}
        badge={`${inactivityDays} días`}
      >
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <label className="block text-sm font-medium mb-1.5">Días sin medidas para alertar</label>
            <div className="flex items-center gap-3 flex-wrap">
              <input
                type="number"
                min={1}
                max={365}
                value={inactivityDraft}
                onChange={e => setInactivityDraft(e.target.value)}
                className="w-24 rounded-md border px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <span className="text-sm text-muted-foreground">días</span>
              <div className="flex gap-2">
                {[7, 14, 30].map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setInactivityDraft(String(d))}
                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                      inactivityDraft === String(d)
                        ? 'border-primary bg-primary/10 text-primary font-medium'
                        : 'border-muted text-muted-foreground hover:border-primary/50'
                    }`}
                  >
                    {d === 7 ? '1 sem' : d === 14 ? '2 sem' : '1 mes'}
                  </button>
                ))}
              </div>
            </div>
            {inactivityDays !== parseInt(inactivityDraft || '0') && (
              <p className="text-xs text-muted-foreground mt-1.5">Valor actual: {inactivityDays} días</p>
            )}
          </div>
          <Button size="sm" onClick={handleSaveAlert} disabled={savingAlert || inactivityDraft === String(inactivityDays)}>
            {savingAlert ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </Accordion>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}
