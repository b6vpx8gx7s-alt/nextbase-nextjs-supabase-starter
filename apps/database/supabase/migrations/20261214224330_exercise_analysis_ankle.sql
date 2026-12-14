-- Tobillo: plantillas de elevación de pantorrilla, límites de tobillo y clasificador.
alter table public.gym_client_motion_limits drop constraint if exists gym_client_motion_limits_joint_check;
alter table public.gym_client_motion_limits add constraint gym_client_motion_limits_joint_check
  check (joint = any (array['knee','hip','elbow','shoulder','torso','ankle']));

insert into public.exercise_analysis_templates (key, name, kind, camera_view, spec) values
  ('calf_raise', 'Elevación de pantorrilla de pie', 'reps', 'lateral', '{"joint": "ankle", "mode": "up", "rest": 112, "peak": 125, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "height", "label": "Altura (en puntas)", "metric": "ext", "unit": "°", "ok": [135, null], "warn": [125, null], "fix": "Sube hasta quedar bien en puntas de pie."}, {"id": "knee", "label": "Rodillas estiradas", "metric": "min.knee", "unit": "°", "ok": [160, null], "warn": [150, null], "fix": "Mantén las rodillas estiradas: el impulso sale del tobillo, no de las piernas."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja el talón despacio, en al menos 1 s."}]}'::jsonb),
  ('calf_raise_seated', 'Elevación de pantorrilla sentado', 'reps', 'lateral', '{"joint": "ankle", "mode": "up", "rest": 112, "peak": 125, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "height", "label": "Altura (en puntas)", "metric": "ext", "unit": "°", "ok": [135, null], "warn": [125, null], "fix": "Sube los talones lo más alto que puedas."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja el talón despacio, en al menos 1 s."}]}'::jsonb)
on conflict (key) do nothing;

create or replace function public.classify_exercise_for_analysis_v2(p_nombre text, p_patron text, p_equipo text, out template text, out reason text)
language plpgsql immutable set search_path = public as $$
declare
  n text := lower(translate(coalesce(p_nombre,''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
  base record;
begin
  -- Elevación de pantorrilla con peso libre o sin peso: se mide el tobillo.
  if n ~ '(elevacion de (pantorrillas?|gemelos?|talones)|^pantorrillas de pie)'
     and coalesce(p_equipo, '') <> 'maquina'
     and n !~ '(maquina|smith|hack|polea|trineo|palanca|prensa|estiramiento|rotatorio|oscilante|balon|banda|invers)' then
    template := case when n like '%sentado%' then 'calf_raise_seated' else 'calf_raise' end;
    reason := null;
    return;
  end if;

  select * into base from public.classify_exercise_for_analysis(p_nombre, p_patron, p_equipo);
  template := base.template;
  reason := base.reason;
  if base.template is not null or coalesce(base.reason, '') not like 'Sin plantilla%' then
    return;
  end if;

  if n ~ '(oblicu|lateral|giro|rotacion|ruso|cruzad|alterna|arranque|sumo|rocky|alrededor)' and n !~ '(jalon lateral|jalon en polea|hiperextension)' then
    template := null;
  elsif n like '%face pull%' then
    template := 'row_upright';
  elsif n like '%pullover%' then
    template := 'pullover';
  elsif n like '%jalon%' and (n like '%recto%' or n like '%brazos rectos%') and (n like '%polea%' or n like '%cable%' or n like '%banda%') then
    template := 'straight_arm';
  elsif n like '%jalon%' and (n like '%polea%' or n like '%cable%' or n like '%banda%' or n like '%al pecho%') then
    template := 'pulldown';
  elsif n like '%jalon%' and (n like '%mancuerna%' or n like '%barra%') then
    template := 'pullover';
  elsif n ~ '(nordico|gluteo.isquial)' or (n ~ '(curl|flexion) de piernas? invers') then
    template := 'nordic';
  elsif n ~ '(curl femoral|curl de piernas?|curl de isquio)' then
    template := 'leg_curl';
  elsif n ~ '(extension de rodilla|extension de pierna|extension de cuadriceps)' then
    template := 'leg_ext';
  elsif n like '%prensa%' then
    template := 'leg_press';
  elsif n ~ '(step.?up|subida al cajon|subida a banco|subida al banco)' then
    template := 'stepup';
  elsif n ~ '(hiperextension|extension de espalda|extension reversa|extension lumbar)' then
    template := 'hip_ext';
  elsif n ~ '(rueda abdominal|rollout|extension de rueda|ab wheel)' then
    template := 'rollout';
  elsif n ~ '(elevacion de piernas?|leg raise)' and n !~ 'sentado' then
    template := 'leg_raise';
  elsif n ~ '(sit.?up|abdominales completos|abdominal completo)' and n !~ 'navaja' then
    template := 'situp';
  elsif n ~ '(crunch|encogimiento abdominal|abdominales parciales)' and n !~ '(invers|polea|cable|banda|balon)' then
    template := 'crunch';
  end if;

  if template is not null then
    reason := null;
  end if;
end;
$$;

-- Ejercicios existentes de pantorrilla que hoy figuran como no analizables.
update public.exercise_analysis_specs s
set template = c.template, analyzable = true, not_analyzable_reason = null,
    kind = 'reps', camera_view = 'lateral', source = 'ia', updated_at = now()
from public.exercises e
cross join lateral public.classify_exercise_for_analysis_v2(e.nombre, e.patron, e.equipo) c
where s.exercise_id = e.id and s.business_id is null and s.template is null
  and c.template in ('calf_raise', 'calf_raise_seated');
