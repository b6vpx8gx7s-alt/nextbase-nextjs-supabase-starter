alter table public.gym_client_motion_limits add column warn_angle numeric null check (warn_angle between 0 and 200);
comment on column public.gym_client_motion_limits.warn_angle is 'Umbral de advertencia (zona amarilla) antes del límite. Para min_angle debe ser >= angle (ej. advertir a 95°, límite 90°); para max_angle <= angle.';
