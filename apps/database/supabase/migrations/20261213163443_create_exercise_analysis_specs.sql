-- Fichas de análisis de técnica por video (MediaPipe) por ejercicio.
-- business_id null = ficha global RODA; con business_id = versión propia del negocio.
create table public.exercise_analysis_specs (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  business_id uuid null,
  analyzable boolean not null default true,
  kind text not null default 'reps' check (kind in ('reps','hold')),
  camera_view text not null default 'lateral' check (camera_view in ('lateral','frontal')),
  spec jsonb not null default '{}'::jsonb,
  source text not null default 'ia' check (source in ('ia','demostracion','manual')),
  status text not null default 'borrador' check (status in ('borrador','aprobado','desactivado')),
  not_analyzable_reason text null,
  approved_by uuid null,
  approved_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index exercise_analysis_specs_global_uq on public.exercise_analysis_specs (exercise_id) where business_id is null;
create unique index exercise_analysis_specs_business_uq on public.exercise_analysis_specs (exercise_id, business_id) where business_id is not null;
create index exercise_analysis_specs_business_idx on public.exercise_analysis_specs (business_id);
create index exercise_analysis_specs_status_idx on public.exercise_analysis_specs (status);

create or replace function public.set_exercise_analysis_specs_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger exercise_analysis_specs_updated_at
before update on public.exercise_analysis_specs
for each row execute function public.set_exercise_analysis_specs_updated_at();

alter table public.exercise_analysis_specs enable row level security;

create policy exercise_analysis_specs_read on public.exercise_analysis_specs
for select to authenticated using (
  business_id is null
  or business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid())
  or business_id in (
    select gc.business_id from public.gym_clients gc
    join public.gym_client_users gcu on gcu.gym_client_id = gc.id
    where gcu.auth_user_id = auth.uid()
  )
  or exists (select 1 from public.super_admins sa where sa.user_id = auth.uid())
);

create policy exercise_analysis_specs_business_write on public.exercise_analysis_specs
for all to authenticated
using (business_id is not null and business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()))
with check (business_id is not null and business_id in (select p.business_id from public.profiles p where p.user_id = auth.uid()));

create policy exercise_analysis_specs_superadmin_write on public.exercise_analysis_specs
for all to authenticated
using (exists (select 1 from public.super_admins sa where sa.user_id = auth.uid()))
with check (exists (select 1 from public.super_admins sa where sa.user_id = auth.uid()));

comment on table public.exercise_analysis_specs is 'Fichas de análisis de técnica por video (MediaPipe). business_id null = ficha global RODA; con business_id = versión propia del negocio.';
