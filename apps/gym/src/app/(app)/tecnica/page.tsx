import { TechniqueSpecsPanel } from '@/components/technique/TechniqueSpecsPanel';

export default function TecnicaPage() {
  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Análisis de técnica</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Revisa cómo mide la cámara cada ejercicio: ajusta los rangos, pruébalos y apruébalos para tus clientes.
        </p>
      </div>
      <TechniqueSpecsPanel />
    </div>
  );
}
