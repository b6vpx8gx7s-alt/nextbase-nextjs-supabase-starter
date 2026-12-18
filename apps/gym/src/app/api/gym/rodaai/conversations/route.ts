import { NextRequest } from 'next/server';
import { extractRodaAIContext } from '../context';
import { createGymAdminClient } from '@/app/api/gym/_helpers';

// GET /api/gym/rodaai/conversations — últimas conversaciones del propio usuario.
export async function GET(request: NextRequest) {
  try {
    const ctx = await extractRodaAIContext(request);
    const { data, error } = await createGymAdminClient()
      .from('rodaai_conversations')
      .select('id, title, updated_at, created_at')
      .eq('user_id', ctx.userId)
      .eq('business_id', ctx.businessId)
      .order('updated_at', { ascending: false, nullsFirst: false })
      .limit(20);
    if (error) throw error;
    return Response.json({ conversations: data ?? [] });
  } catch (err) {
    const unauthorized = err instanceof Error && err.message.startsWith('Unauthorized');
    if (!unauthorized) console.error('[RodaAI conversations]', err);
    return Response.json({ error: unauthorized ? 'No autorizado' : 'Error' }, { status: unauthorized ? 401 : 500 });
  }
}
