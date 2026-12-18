// Herramientas de solo lectura añadidas a RodaAI: paquetes y vencimientos,
// análisis de técnica y medidas corporales. Todas filtran por business_id;
// un cliente solo ve lo suyo.
import { createGymAdminClient } from '@/app/api/gym/_helpers';
import { type RodaAIBusinessContext } from './rodaai-business';
import { type RodaAITool, type RodaAIToolInput } from './rodaai-tools';

const TZ = 'America/Bogota';
const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : null;
const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

/** Resuelve el cliente por id o por nombre, siempre dentro del negocio (o el propio, si es cliente). */
async function resolveClient(context: RodaAIBusinessContext, params: RodaAIToolInput) {
  const admin = createGymAdminClient();
  if (context.userRole === 'client') {
    const { data } = await admin
      .from('gym_clients')
      .select('id, nombre, roda_customer_id')
      .eq('id', context.clientIdentifier ?? '')
      .eq('business_id', context.businessId)
      .maybeSingle();
    if (!data) throw new Error('No encontré tu perfil de cliente');
    return data;
  }
  const id = typeof params.clientId === 'string' ? params.clientId.trim() : '';
  const name = typeof params.clientName === 'string' ? params.clientName.trim() : '';
  if (id) {
    const { data } = await admin.from('gym_clients').select('id, nombre, roda_customer_id').eq('id', id).eq('business_id', context.businessId).maybeSingle();
    if (data) return data;
  }
  if (name) {
    const { data } = await admin
      .from('gym_clients')
      .select('id, nombre, roda_customer_id')
      .eq('business_id', context.businessId)
      .ilike('nombre', `%${name.replace(/[%_]/g, '')}%`)
      .limit(5);
    if (data?.length === 1) return data[0];
    if (data && data.length > 1) throw new Error(`Hay varios clientes que coinciden con "${name}": ${data.map((c) => c.nombre).join(', ')}. Pide al usuario que precise.`);
  }
  if (!id && !name) return null;
  throw new Error('No encontré ese cliente en este negocio');
}

const clientParams = {
  clientId: { type: 'string', description: 'UUID del cliente (si lo conoces)' },
  clientName: { type: 'string', description: 'Nombre o parte del nombre del cliente' },
};

// ─── Paquetes y vencimientos ───────────────────────────────────────────

export const getPackagesStatusTool: RodaAITool = {
  name: 'get_packages_status',
  description:
    'Paquetes de sesiones vendidos por el negocio: cuáles vencen pronto, cuáles tienen pocas sesiones restantes, cuáles ya vencieron y cuáles tienen el pago pendiente. Úsala para preguntas de vencimientos, renovaciones, pagos o mensualidades.',
  category: 'gym',
  inputSchema: {
    type: 'object',
    properties: {
      days: { type: 'number', description: 'Ventana en días para "vence pronto" (por defecto 14)' },
      ...clientParams,
    },
    required: [],
  },
  execute: async (context, params) => {
    if (context.userRole !== 'trainer') throw new Error('Solo el entrenador puede consultar los paquetes del negocio');
    const admin = createGymAdminClient();
    const days = Math.min(Math.max(Number(params.days) || 14, 1), 120);
    const client = await resolveClient(context, params);

    let q = admin
      .from('client_packages')
      .select('id, customer_id, sessions_total, sessions_used, sessions_remaining, payment_status, payment_method, expires_at, created_at, packages(name, price, validity_days), customers(name, phone)')
      .eq('business_id', context.businessId)
      .order('expires_at', { ascending: true })
      .limit(200);
    if (client) {
      if (!client.roda_customer_id) return { success: true, cliente: client.nombre, nota: 'Este cliente del gimnasio no está vinculado a un cliente de reservas de RODA, así que no tiene paquetes asociados.' };
      q = q.eq('customer_id', client.roda_customer_id);
    }
    const { data, error } = await q;
    if (error) throw error;

    // Nombre del cliente del gimnasio vinculado (si existe)
    const custIds = [...new Set((data ?? []).map((p) => p.customer_id).filter(Boolean))];
    const { data: gymLinks } = custIds.length
      ? await admin.from('gym_clients').select('nombre, roda_customer_id').eq('business_id', context.businessId).in('roda_customer_id', custIds)
      : { data: [] as { nombre: string; roda_customer_id: string }[] };
    const gymName = Object.fromEntries((gymLinks ?? []).map((g) => [g.roda_customer_id, g.nombre]));

    const rows = (data ?? []).map((p) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pk = p.packages as any, cu = p.customers as any;
      const left = p.expires_at ? daysUntil(p.expires_at) : null;
      return {
        cliente: gymName[p.customer_id] ?? cu?.name ?? 'Sin nombre',
        telefono: cu?.phone ?? null,
        paquete: pk?.name ?? 'Paquete',
        sesiones: `${p.sessions_remaining ?? (p.sessions_total ?? 0) - (p.sessions_used ?? 0)} de ${p.sessions_total ?? '?'} restantes`,
        sesiones_restantes: p.sessions_remaining ?? null,
        vence: fmtDate(p.expires_at),
        dias_para_vencer: left,
        pago: p.payment_status,
      };
    });
    const activos = rows.filter((r) => r.dias_para_vencer == null || r.dias_para_vencer >= 0);
    return {
      success: true,
      ventana_dias: days,
      total_paquetes: rows.length,
      vencen_pronto: activos.filter((r) => r.dias_para_vencer != null && r.dias_para_vencer <= days),
      pocas_sesiones: activos.filter((r) => r.sesiones_restantes != null && r.sesiones_restantes <= 2),
      vencidos_ultimos_30_dias: rows.filter((r) => r.dias_para_vencer != null && r.dias_para_vencer < 0 && r.dias_para_vencer >= -30),
      pago_pendiente: rows.filter((r) => r.pago && !['confirmed', 'paid', 'pagado', 'confirmado'].includes(String(r.pago).toLowerCase())),
      ...(client ? { cliente: client.nombre, paquetes: rows } : {}),
    };
  },
};

// ─── Análisis de técnica ───────────────────────────────────────────────

export const getTechniqueSummaryTool: RodaAITool = {
  name: 'get_technique_summary',
  description:
    'Resultados del análisis de técnica por video: últimos análisis (ejercicio, repeticiones, puntuación, si se salió de sus límites, si el entrenador ya dio retroalimentación) y los límites de movimiento activos. Sin cliente, resume todo el negocio (últimos 14 días).',
  category: 'gym',
  inputSchema: { type: 'object', properties: { ...clientParams }, required: [] },
  execute: async (context, params) => {
    const admin = createGymAdminClient();
    const client = await resolveClient(context, params);
    const since = new Date(Date.now() - (client ? 60 : 14) * 86_400_000).toISOString();

    let q = admin
      .from('gym_technique_analyses')
      .select('client_id, exercise_id, recorded_role, reps_count, avg_score, violations_count, trainer_feedback, created_at, exercises(nombre), gym_clients(nombre)')
      .eq('business_id', context.businessId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(client ? 20 : 40);
    if (client) q = q.eq('client_id', client.id);
    const { data, error } = await q;
    if (error) throw error;

    const analisis = (data ?? []).map((a) => ({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cliente: (a.gym_clients as any)?.nombre,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ejercicio: (a.exercises as any)?.nombre,
      fecha: fmtDate(a.created_at),
      grabado_por: a.recorded_role,
      repeticiones: a.reps_count,
      puntuacion: a.avg_score,
      salidas_de_limite: a.violations_count,
      // El cliente no necesita saber si ya hay feedback pendiente del entrenador.
      ...(context.userRole === 'trainer' ? { feedback_dado: !!a.trainer_feedback } : { comentario_entrenador: a.trainer_feedback ?? null }),
    }));

    let limites: unknown[] = [];
    if (client) {
      const { data: lim } = await admin
        .from('gym_client_motion_limits')
        .select('joint, limit_kind, angle, warn_angle, severity, motivo, active')
        .eq('business_id', context.businessId)
        .eq('client_id', client.id)
        .eq('active', true);
      limites = (lim ?? []).map((l) => ({
        articulacion: l.joint,
        tipo: l.limit_kind === 'min_angle' ? 'no bajar de' : 'no pasar de',
        grados: l.angle,
        aviso_desde: l.warn_angle,
        severidad: l.severity,
        // El motivo es dato de salud: solo para el negocio y el propio cliente (ya filtrado).
        motivo: l.motivo,
      }));
    }

    const pendientes = context.userRole === 'trainer' ? analisis.filter((a) => (a.salidas_de_limite ?? 0) > 0 && !('feedback_dado' in a && a.feedback_dado)) : [];
    return {
      success: true,
      ...(client ? { cliente: client.nombre, limites_activos: limites } : { periodo: 'últimos 14 días' }),
      total: analisis.length,
      con_salidas_de_limite_sin_feedback: pendientes.length,
      analisis,
    };
  },
};

// ─── Medidas corporales ────────────────────────────────────────────────

export const getBodyMeasurementsTool: RodaAITool = {
  name: 'get_body_measurements',
  description: 'Medidas corporales de un cliente (peso, cintura, brazo, etc.): primera y última medición de cada una y el cambio entre ambas.',
  category: 'gym',
  inputSchema: { type: 'object', properties: { ...clientParams }, required: [] },
  execute: async (context, params) => {
    const client = await resolveClient(context, params);
    if (!client) throw new Error('Indica de qué cliente quieres las medidas');
    const admin = createGymAdminClient();
    const { data, error } = await admin
      .from('gym_measurements')
      .select('measurement_type, value, unit, measured_at')
      .eq('business_id', context.businessId)
      .eq('client_id', client.id)
      .order('measured_at', { ascending: true })
      .limit(1000);
    if (error) throw error;

    const byType: Record<string, { primera: number; ultima: number; unidad: string; desde: string | null; hasta: string | null; registros: number }> = {};
    for (const m of data ?? []) {
      const v = Number(m.value);
      const e = byType[m.measurement_type];
      if (!e) byType[m.measurement_type] = { primera: v, ultima: v, unidad: m.unit ?? '', desde: fmtDate(m.measured_at), hasta: fmtDate(m.measured_at), registros: 1 };
      else Object.assign(e, { ultima: v, hasta: fmtDate(m.measured_at), registros: e.registros + 1 });
    }
    return {
      success: true,
      cliente: client.nombre,
      medidas: Object.entries(byType).map(([tipo, e]) => ({ tipo, ...e, cambio: Math.round((e.ultima - e.primera) * 10) / 10 })),
    };
  },
};

export const EXTRA_TOOLS: RodaAITool[] = [getPackagesStatusTool, getTechniqueSummaryTool, getBodyMeasurementsTool];
/** Las que un cliente puede usar (con resolveClient limitadas a su propio perfil). */
export const EXTRA_CLIENT_TOOLS = new Set(['get_technique_summary', 'get_body_measurements']);
