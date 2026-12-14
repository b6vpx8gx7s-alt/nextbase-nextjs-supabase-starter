-- Plantillas nuevas de análisis de técnica + clasificador v2 para ejercicios nuevos.
insert into public.exercise_analysis_templates (key, name, kind, camera_view, spec) values
  ('pulldown', 'Jalón en polea / banda', 'reps', 'lateral', '{"joint": "elbow", "mode": "down", "rest": 150, "peak": 100, "ph1": "tirón", "ph2": "regreso", "rules": [{"id": "pull", "label": "Contracción (codo abajo)", "metric": "ext", "unit": "°", "ok": [null, 75], "warn": [null, 90], "fix": "Tira hasta llevar la barra a la altura del pecho, codos hacia abajo."}, {"id": "stretch", "label": "Extensión completa arriba", "metric": "max.elbow", "unit": "°", "ok": [155, null], "warn": [145, null], "fix": "Arriba estira los brazos por completo antes de la siguiente repetición."}, {"id": "swing", "label": "Sin balanceo del torso", "metric": "range.torso", "unit": "°", "ok": [null, 12], "warn": [null, 20], "fix": "No te eches hacia atrás para tirar: baja el peso si necesitas impulso."}, {"id": "tempo", "label": "Regreso controlado", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Deja subir la barra en al menos 1 s."}]}'::jsonb),
  ('straight_arm', 'Jalón con brazos rectos', 'reps', 'lateral', '{"joint": "shoulder", "mode": "down", "rest": 80, "peak": 40, "ph1": "tirón", "ph2": "regreso", "rules": [{"id": "pull", "label": "Recorrido (brazo abajo)", "metric": "ext", "unit": "°", "ok": [null, 25], "warn": [null, 40], "fix": "Lleva las manos hasta los muslos."}, {"id": "elbow", "label": "Brazos casi rectos", "metric": "min.elbow", "unit": "°", "ok": [145, null], "warn": [130, null], "fix": "Mantén los codos casi estirados: no lo conviertas en un jalón al pecho."}, {"id": "swing", "label": "Sin balanceo del torso", "metric": "range.torso", "unit": "°", "ok": [null, 12], "warn": [null, 20], "fix": "Torso quieto: que se muevan solo los brazos."}, {"id": "tempo", "label": "Regreso controlado", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Sube los brazos en al menos 1 s."}]}'::jsonb),
  ('pullover', 'Pullover', 'reps', 'lateral', '{"joint": "shoulder", "mode": "up", "rest": 110, "peak": 140, "ph1": "bajada", "ph2": "subida", "rules": [{"id": "range", "label": "Recorrido (brazos atrás)", "metric": "ext", "unit": "°", "ok": [155, null], "warn": [140, null], "fix": "Lleva el peso por detrás de la cabeza hasta sentir el estiramiento, sin dolor."}, {"id": "elbow", "label": "Codos fijos", "metric": "range.elbow", "unit": "°", "ok": [null, 20], "warn": [null, 30], "fix": "Mantén el ángulo del codo fijo: el movimiento sale del hombro."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t1", "unit": " s", "ok": [1.2, null], "warn": [0.8, null], "fix": "Baja en al menos 1.2 s."}]}'::jsonb),
  ('situp', 'Abdominal completo', 'reps', 'lateral', '{"joint": "hip", "mode": "down", "rest": 115, "peak": 85, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "range", "label": "Flexión completa del tronco", "metric": "ext", "unit": "°", "ok": [null, 70], "warn": [null, 85], "fix": "Sube el tronco por completo, sin jalar del cuello."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja despacio, en al menos 1 s, sin dejarte caer."}]}'::jsonb),
  ('crunch', 'Crunch abdominal', 'reps', 'lateral', '{"joint": "torso", "mode": "down", "rest": 80, "peak": 72, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "range", "label": "Despegue de hombros", "metric": "ext", "unit": "°", "ok": [null, 65], "warn": [null, 72], "fix": "Despega los omóplatos del piso contrayendo el abdomen."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [0.8, null], "warn": [0.5, null], "fix": "Baja controlado, sin dejarte caer."}]}'::jsonb),
  ('leg_raise', 'Elevación de piernas', 'reps', 'lateral', '{"joint": "hip", "mode": "down", "rest": 155, "peak": 120, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "range", "label": "Altura de piernas", "metric": "ext", "unit": "°", "ok": [null, 100], "warn": [null, 115], "fix": "Sube las piernas hasta unos 90° respecto al tronco."}, {"id": "swing", "label": "Sin balanceo", "metric": "range.torso", "unit": "°", "ok": [null, 15], "warn": [null, 25], "fix": "Evita balancearte: sube con el abdomen, no con impulso."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja las piernas en al menos 1 s."}]}'::jsonb),
  ('hip_ext', 'Hiperextensión / extensión de cadera', 'reps', 'lateral', '{"joint": "hip", "mode": "up", "rest": 135, "peak": 158, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "lock", "label": "Extensión de cadera arriba", "metric": "ext", "unit": "°", "ok": [165, null], "warn": [155, null], "fix": "Sube hasta alinear el tronco con las piernas, sin arquear de más."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja en al menos 1 s."}]}'::jsonb),
  ('leg_curl', 'Curl femoral', 'reps', 'lateral', '{"joint": "knee", "mode": "down", "rest": 150, "peak": 105, "ph1": "flexión", "ph2": "regreso", "rules": [{"id": "range", "label": "Flexión de rodilla", "metric": "ext", "unit": "°", "ok": [null, 75], "warn": [null, 90], "fix": "Lleva el talón hacia el glúteo, más allá de 90°."}, {"id": "hip", "label": "Cadera quieta", "metric": "range.hip", "unit": "°", "ok": [null, 15], "warn": [null, 25], "fix": "No levantes ni muevas la cadera para ayudarte."}, {"id": "tempo", "label": "Regreso controlado", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Estira la pierna en al menos 1 s."}]}'::jsonb),
  ('nordic', 'Curl nórdico / glúteo-isquio', 'reps', 'lateral', '{"joint": "knee", "mode": "up", "rest": 110, "peak": 135, "ph1": "bajada", "ph2": "subida", "rules": [{"id": "range", "label": "Bajada (rodilla abierta)", "metric": "ext", "unit": "°", "ok": [150, null], "warn": [135, null], "fix": "Baja hacia adelante lo más lejos que controles."}, {"id": "hip", "label": "Cadera extendida", "metric": "min.hip", "unit": "°", "ok": [150, null], "warn": [135, null], "fix": "Mantén la cadera estirada: cuerpo recto de rodillas a hombros."}, {"id": "tempo", "label": "Bajada lenta", "metric": "t1", "unit": " s", "ok": [2, null], "warn": [1.2, null], "fix": "Frena la bajada: al menos 2 s."}]}'::jsonb),
  ('leg_ext', 'Extensión de rodilla', 'reps', 'lateral', '{"joint": "knee", "mode": "up", "rest": 115, "peak": 150, "ph1": "extensión", "ph2": "regreso", "rules": [{"id": "lock", "label": "Extensión completa", "metric": "ext", "unit": "°", "ok": [165, null], "warn": [155, null], "fix": "Estira la rodilla por completo arriba."}, {"id": "tempo", "label": "Regreso controlado", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja en al menos 1 s."}]}'::jsonb),
  ('leg_press', 'Prensa de piernas', 'reps', 'lateral', '{"joint": "knee", "mode": "down", "rest": 150, "peak": 115, "ph1": "bajada", "ph2": "empuje", "rules": [{"id": "depth", "label": "Profundidad (rodilla abajo)", "metric": "ext", "unit": "°", "ok": [null, 95], "warn": [null, 110], "fix": "Baja hasta que la rodilla quede cerca de 90°."}, {"id": "lock", "label": "Extensión arriba", "metric": "max.knee", "unit": "°", "ok": [155, null], "warn": [145, null], "fix": "Extiende casi por completo, sin bloquear de golpe."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t1", "unit": " s", "ok": [1.2, null], "warn": [0.8, null], "fix": "Baja en al menos 1.2 s."}]}'::jsonb),
  ('stepup', 'Step-up', 'reps', 'lateral', '{"joint": "knee", "mode": "up", "rest": 130, "peak": 160, "ph1": "subida", "ph2": "bajada", "rules": [{"id": "lock", "label": "Extensión completa arriba", "metric": "ext", "unit": "°", "ok": [168, null], "warn": [158, null], "fix": "Termina de pie sobre el cajón, con la rodilla estirada."}, {"id": "torso", "label": "Torso erguido arriba", "metric": "atExt.torso", "unit": "°", "ok": [null, 15], "warn": [null, 25], "fix": "Sube con el pecho erguido, sin inclinarte para impulsarte."}, {"id": "tempo", "label": "Bajada controlada", "metric": "t2", "unit": " s", "ok": [1, null], "warn": [0.6, null], "fix": "Baja en al menos 1 s."}]}'::jsonb),
  ('rollout', 'Rueda abdominal / rollout', 'reps', 'lateral', '{"joint": "shoulder", "mode": "up", "rest": 100, "peak": 135, "ph1": "salida", "ph2": "regreso", "rules": [{"id": "range", "label": "Extensión de brazos", "metric": "ext", "unit": "°", "ok": [150, null], "warn": [135, null], "fix": "Rueda hacia adelante hasta donde puedas sostener sin hundir la cadera."}, {"id": "hip", "label": "Cadera alineada", "metric": "atExt.hip", "unit": "°", "ok": [155, null], "warn": [140, null], "fix": "No te dobles por la cadera: el cuerpo avanza en bloque."}, {"id": "tempo", "label": "Salida controlada", "metric": "t1", "unit": " s", "ok": [1.5, null], "warn": [1, null], "fix": "Sal despacio, en al menos 1.5 s."}]}'::jsonb)
on conflict (key) do nothing;


create or replace function public.classify_exercise_for_analysis_v2(p_nombre text, p_patron text, p_equipo text, out template text, out reason text)
language plpgsql immutable set search_path = public as $$
declare
  n text := lower(translate(coalesce(p_nombre,''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
  base record;
begin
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

create or replace function public.exercises_create_analysis_spec()
returns trigger language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select * into c from public.classify_exercise_for_analysis_v2(new.nombre, new.patron, new.equipo);
  insert into public.exercise_analysis_specs (exercise_id, business_id, analyzable, template, kind, camera_view, spec, source, status, not_analyzable_reason)
  select new.id, case when new.visibility = 'private' then new.business_id else null end, c.template is not null, c.template,
         coalesce(tp.kind, 'reps'), coalesce(tp.camera_view, 'lateral'), '{}'::jsonb, 'ia', 'borrador', c.reason
  from (select 1) x left join public.exercise_analysis_templates tp on tp.key = c.template
  on conflict do nothing;
  return new;
end;
$$;
