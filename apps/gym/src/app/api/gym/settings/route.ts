import { NextResponse } from 'next/server';
import { getClientAndContext, createGymAdminClient } from '../_helpers';

export async function GET() {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const admin = createGymAdminClient();
    const { data } = await admin
      .from('businesses')
      .select('gym_inactivity_alert_days')
      .eq('id', ctx.businessId)
      .single();

    return NextResponse.json({
      gym_inactivity_alert_days: data?.gym_inactivity_alert_days ?? 30,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { ctx } = await getClientAndContext();
    if (!ctx) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

    const body = await request.json() as { gym_inactivity_alert_days?: number };
    const days = body.gym_inactivity_alert_days;

    if (days == null || !Number.isInteger(days) || days < 1 || days > 365) {
      return NextResponse.json({ error: 'Valor entre 1 y 365 días' }, { status: 400 });
    }

    const admin = createGymAdminClient();
    const { error } = await admin
      .from('businesses')
      .update({ gym_inactivity_alert_days: days })
      .eq('id', ctx.businessId);

    if (error) throw new Error(error.message);

    return NextResponse.json({ ok: true, gym_inactivity_alert_days: days });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}
