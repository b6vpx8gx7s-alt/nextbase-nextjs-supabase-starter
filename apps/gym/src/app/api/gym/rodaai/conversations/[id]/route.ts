import { NextRequest } from 'next/server';
import { extractRodaAIContext } from '../../context';
import { createGymAdminClient } from '@/app/api/gym/_helpers';

const UUID = /^[0-9a-f-]{36}$/i;

// GET /api/gym/rodaai/conversations/[id] — mensajes de una conversación propia.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID.test(id)) return Response.json({ error: 'No encontrada' }, { status: 404 });
    const ctx = await extractRodaAIContext(request);
    const { data } = await createGymAdminClient()
      .from('rodaai_conversations')
      .select('id, title, messages')
      .eq('id', id)
      .eq('user_id', ctx.userId)
      .eq('business_id', ctx.businessId)
      .maybeSingle();
    if (!data) return Response.json({ error: 'No encontrada' }, { status: 404 });
    type M = { role: string; content: string; timestamp?: string; toolsUsed?: Array<{ name: string }> };
    const messages = ((data.messages as M[]) ?? [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content, timestamp: m.timestamp ?? null, toolsUsed: (m.toolsUsed ?? []).map((t) => ({ name: t.name })) }));
    return Response.json({ id: data.id, title: data.title, messages });
  } catch (err) {
    const unauthorized = err instanceof Error && err.message.startsWith('Unauthorized');
    if (!unauthorized) console.error('[RodaAI conversation]', err);
    return Response.json({ error: unauthorized ? 'No autorizado' : 'Error' }, { status: unauthorized ? 401 : 500 });
  }
}

// DELETE /api/gym/rodaai/conversations/[id] — borra una conversación propia.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID.test(id)) return Response.json({ error: 'No encontrada' }, { status: 404 });
    const ctx = await extractRodaAIContext(request);
    const { error } = await createGymAdminClient()
      .from('rodaai_conversations')
      .delete()
      .eq('id', id)
      .eq('user_id', ctx.userId)
      .eq('business_id', ctx.businessId);
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (err) {
    const unauthorized = err instanceof Error && err.message.startsWith('Unauthorized');
    if (!unauthorized) console.error('[RodaAI conversation delete]', err);
    return Response.json({ error: unauthorized ? 'No autorizado' : 'Error' }, { status: unauthorized ? 401 : 500 });
  }
}
