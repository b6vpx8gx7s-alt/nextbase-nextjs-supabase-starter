-- Límites de movimiento por cliente (los define el entrenador) e historial de análisis de técnica.
create table public.gym_client_motion_limits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  client_id uuid not null references public.gym_clients(id) on delete cascade,
  joint text not null check (joint in ('knee','hip','elbow','shoulder','torso')),
  side text not null default 'ambos' check (side in ('ambos','izquierdo','derecho')),
  limit_kind text not null check (limit_kind in ('min_angle','max_angle')),
  angle numeric not null check (angle between 0 and 200),
  applies_to text not null default 'todos' check (applies_to in ('todos','plantillas','ejercicios')),
  templates text[] not null default '{}',
  exercise_ids uuid[] not null default '{}',
  severity text not null default 'alto' check (severity in ('advertencia','alto')),
  motivo text null,
  active boolean not null default true,
  created_by uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.gym_client_motion_limits is 'Límites de movimiento por cliente definidos por el entrenador. min_angle: el ángulo de la articulación no debe bajar de X (ej. rodilla >= 90° = no flexionar más de 90°). max_angle: no debe superar X. motivo es dato de salud (Ley 1581).';
create index gym_client_motion_limits_client_idx on public.gym_client_motion_limits (client_id) where active;
create index gym_client_motion_limits_business_idx on public.gym_client_motion_limits (business_id);
create trigger gym_client_motion_limits_updated_at before update on public.gym_client_motion_limits
for each row execute function public.set_exercise_analysis_specs_updated_at();

create table public.gym_technique_analyses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  client_id uuid not null references public.gym_clients(id) on delete cascade,
  exercise_id uuid null references public.exercises(id) on delete set null,
  template text null,
  recorded_by uuid null,
  recorded_role text not null default 'cliente' check (recorded_role in ('cliente','entrenador')),
  reps_count integer not null default 0,
  avg_score numeric null,
  results jsonb not null default '{}'::jsonb,
  limit_violations jsonb not null default '[]'::jsonb,
  violations_count integer not null default 0,
  trainer_feedback text null,
  feedback_by uuid null,
  feedback_at timestamptz null,
  client_seen_at timestamptz null,
  created_at timestamptz not null default now()
);
comment on table public.gym_technique_analyses is 'Historial de análisis de técnica por video. Solo números (ángulos, tiempos, puntajes); el video no se guarda.';
create index gym_technique_analyses_client_idx on public.gym_technique_analyses (client_id, created_at desc);
create index gym_technique_analyses_business_alerts_idx on public.gym_technique_analyses (business_id, created_at desc) where violations_count > 0;

alter table public.gym_client_motion_limits enable row level security;
alter table public.gym_technique_analyses enable row level security;

create policy motion_limits_business_all on public.gym_client_motion_limits for all to authenticated
using (business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()))
with check (business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()));

create policy motion_limits_client_read on public.gym_client_motion_limits for select to authenticated
using (client_id in (select gcu.gym_client_id from public.gym_client_users gcu where gcu.auth_user_id = auth.uid())
    or client_id in (select gc.id from public.gym_clients gc where gc.roda_customer_id = auth.uid()));

create policy technique_analyses_business_all on public.gym_technique_analyses for all to authenticated
using (business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()))
with check (business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()));

create policy technique_analyses_client_read on public.gym_technique_analyses for select to authenticated
using (client_id in (select gcu.gym_client_id from public.gym_client_users gcu where gcu.auth_user_id = auth.uid())
    or client_id in (select gc.id from public.gym_clients gc where gc.roda_customer_id = auth.uid()));

create policy technique_analyses_client_insert on public.gym_technique_analyses for insert to authenticated
with check (
  recorded_role = 'cliente'
  and trainer_feedback is null
  and (client_id in (select gcu.gym_client_id from public.gym_client_users gcu where gcu.auth_user_id = auth.uid())
    or client_id in (select gc.id from public.gym_clients gc where gc.roda_customer_id = auth.uid()))
  and business_id = (select gc.business_id from public.gym_clients gc where gc.id = client_id)
);
