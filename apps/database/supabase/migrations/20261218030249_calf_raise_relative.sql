-- Elevación de pantorrilla: umbrales relativos a la posición inicial de cada persona.
-- Con el pie apoyado, el ángulo rodilla–tobillo–punta real es ~115–135° (no 90–100°),
-- y varía con el calzado; un umbral fijo de 112° impedía contar repeticiones.
update public.exercise_analysis_templates
set spec = '{"joint": "ankle", "mode": "up", "relative": true, "rest": 8, "peak": 15, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "height", "label": "Altura (en puntas)", "metric": "rise", "unit": "°", "ok": [25, null], "warn": [15, null], "fix": "Sube hasta quedar bien en puntas de pie."}, {"id": "knee", "label": "Rodillas estiradas", "metric": "min.knee", "unit": "°", "ok": [160, null], "warn": [150, null], "fix": "Mantén las rodillas estiradas: el impulso sale del tobillo, no de las piernas."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja el talón despacio, en al menos 1 s."}]}'::jsonb,
    updated_at = now()
where key = 'calf_raise';

update public.exercise_analysis_templates
set spec = '{"joint": "ankle", "mode": "up", "relative": true, "rest": 8, "peak": 15, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "height", "label": "Altura (en puntas)", "metric": "rise", "unit": "°", "ok": [25, null], "warn": [15, null], "fix": "Sube los talones lo más alto que puedas."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja el talón despacio, en al menos 1 s."}]}'::jsonb,
    updated_at = now()
where key = 'calf_raise_seated';

-- Ajustes de negocio sobre estas plantillas con reglas que ya no existen ("ext" absoluto) se descartan.
update public.exercise_analysis_specs
set spec = '{}'::jsonb, updated_at = now()
where business_id is not null and template in ('calf_raise', 'calf_raise_seated') and spec ? 'rules';
