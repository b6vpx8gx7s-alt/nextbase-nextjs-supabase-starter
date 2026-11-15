import { NextResponse } from 'next/server';
import { getClientAndContext, createGymAdminClient } from '../_helpers';

export async function GET(request: Request) {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('client_id');
    if (!clientId) return NextResponse.json({ error: 'client_id requerido' }, { status: 400 });

    const admin = createGymAdminClient();

    const [{ data: goals }, { data: measurements }] = await Promise.all([
      admin
        .from('gym_body_goals')
        .select('id, measurement_type, target_value, target_date, created_at')
        .eq('client_id', clientId)
        .eq('business_id', ctx.businessId)
        .order('created_at'),
      admin
        .from('gym_measurements')
        .select('measurement_type, value, measured_at')
        .eq('client_id', clientId)
        .eq('business_id', ctx.businessId)
        .order('measured_at', { ascending: false })
        .limit(100),
    ]);

    // Get latest value per measurement type
    const latestByType: Record<string, number> = {};
    for (const m of measurements ?? []) {
      if (!(m.measurement_type in latestByType)) {
        latestByType[m.measurement_type] = m.value;
      }
    }

    const goalsWithProgress = (goals ?? []).map(g => ({
      ...g,
      current_value: latestByType[g.measurement_type] ?? null,
    }));

    return NextResponse.json({ goals: goalsWithProgress });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const body = await request.json() as {
      client_id: string;
      measurement_type: string;
      target_value: number;
      target_date?: string | null;
    };

    if (!body.client_id || !body.measurement_type || body.target_value == null) {
      return NextResponse.json({ error: 'Faltan campos requeridos' }, { status: 400 });
    }

    const admin = createGymAdminClient();

    const { data, error } = await admin
      .from('gym_body_goals')
      .upsert({
        business_id: ctx.businessId,
        client_id: body.client_id,
        measurement_type: body.measurement_type,
        target_value: body.target_value,
        target_date: body.target_date || null,
      }, { onConflict: 'client_id,measurement_type' })
      .select()
      .single();

    if (error) throw new Error(error.message);

    return NextResponse.json({ goal: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}
