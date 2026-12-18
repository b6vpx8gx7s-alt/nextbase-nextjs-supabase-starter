import { NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { extractRodaAIContext } from '../context';
import { createGymAdminClient } from '@/app/api/gym/_helpers';
import { buildRodaAISystemPrompt, buildRodaAITurnContext, type RodaAIPromptExtras } from '@/lib/rodaai-prompt';
import { getRodaAIBusinessContext, type RodaAIBusinessContext } from '@/lib/rodaai-business';
import { GYM_TOOLS } from '@/lib/rodaai-tools-gym';
import { EXTRA_CLIENT_TOOLS, EXTRA_TOOLS } from '@/lib/rodaai-tools-extra';

export const maxDuration = 60;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = 'claude-sonnet-4-6';
const MAX_STEPS = 8;
const HISTORY = 20; // mensajes previos que se envían al modelo

const ALL_TOOLS = [...GYM_TOOLS, ...EXTRA_TOOLS];
// Un cliente solo puede consultar SU propia información. El resto de herramientas
// (listar clientes, alertas del negocio, cambiar rutinas…) son exclusivas del entrenador.
const CLIENT_TOOLS = new Set(['get_client_profile', 'get_active_routines', 'get_workout_history', ...EXTRA_CLIENT_TOOLS]);

const TOOL_STATUS: Record<string, string> = {
  get_client_profile: 'Revisando el perfil',
  get_active_routines: 'Revisando la rutina',
  get_workout_history: 'Revisando entrenamientos',
  search_clients: 'Buscando clientes',
  get_client_alerts: 'Revisando alertas',
  analyze_injury_notes: 'Analizando notas de sesiones',
  detect_routine_conflicts: 'Buscando conflictos en rutinas',
  detect_limitation_from_sessions: 'Buscando posibles lesiones',
  suggest_exercise_replacement: 'Buscando ejercicios alternativos',
  confirm_exercise_replacement: 'Actualizando la rutina',
  suggest_exercise_restrictions: 'Analizando ejercicios',
  get_packages_status: 'Revisando paquetes y vencimientos',
  get_technique_summary: 'Revisando análisis de técnica',
  get_body_measurements: 'Revisando medidas',
};

type StoredMessage = { role: 'user' | 'assistant'; content: string; timestamp?: string; toolsUsed?: unknown };

async function loadExtras(
  ctx: RodaAIBusinessContext,
  page: { path?: unknown; clientId?: unknown } | undefined
): Promise<RodaAIPromptExtras> {
  const admin = createGymAdminClient();
  const [biz, user] = await Promise.all([
    admin.from('businesses').select('name').eq('id', ctx.businessId).maybeSingle(),
    ctx.userRole === 'trainer' ? admin.auth.admin.getUserById(ctx.userId) : Promise.resolve(null),
  ]);
  const meta = user?.data?.user?.user_metadata as { name?: string; full_name?: string } | undefined;
  const extras: RodaAIPromptExtras = {
    businessName: biz.data?.name ?? null,
    userName: ctx.userName ?? meta?.name ?? meta?.full_name ?? null,
  };
  const path = typeof page?.path === 'string' ? page.path.slice(0, 200) : '';
  if (path) {
    extras.page = { path };
    // Solo se acepta el cliente de la pantalla si pertenece a este negocio (o es el propio cliente).
    const clientId = typeof page?.clientId === 'string' && /^[0-9a-f-]{36}$/i.test(page.clientId) ? page.clientId : null;
    if (clientId && (ctx.userRole === 'trainer' || clientId === ctx.clientIdentifier)) {
      const { data } = await admin.from('gym_clients').select('id, nombre').eq('id', clientId).eq('business_id', ctx.businessId).maybeSingle();
      if (data) extras.page = { path, clientId: data.id, clientName: data.nombre };
    }
  }
  return extras;
}

/**
 * POST /api/gym/rodaai/chat — responde en streaming (Server-Sent Events):
 *   { type: 'start', conversationId } · { type: 'status', text } · { type: 'delta', text }
 *   { type: 'done', conversationId, toolsUsed } · { type: 'error', error }
 */
export async function POST(request: NextRequest) {
  let context: Awaited<ReturnType<typeof extractRodaAIContext>>;
  let businessContext: RodaAIBusinessContext;
  let body: { message?: unknown; conversationId?: unknown; page?: { path?: unknown; clientId?: unknown } };
  try {
    context = await extractRodaAIContext(request);
    businessContext = await getRodaAIBusinessContext(context.userId);
    body = await request.json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error';
    return Response.json({ error: msg.startsWith('Unauthorized') ? 'No autorizado' : 'No se pudo iniciar RodaAI' }, { status: msg.startsWith('Unauthorized') ? 401 : 400 });
  }

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';
  if (!message) return Response.json({ error: 'Escribe un mensaje' }, { status: 400 });
  const requestedConv = typeof body.conversationId === 'string' ? body.conversationId : null;

  const supabase = createGymAdminClient();
  const allowedTools = ALL_TOOLS.filter((t) => businessContext.userRole === 'trainer' || CLIENT_TOOLS.has(t.name));
  const tools: Anthropic.Messages.Tool[] = allowedTools.map((tool, i) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Anthropic.Messages.Tool.InputSchema,
    // Las definiciones de herramientas + instrucciones se cachean entre mensajes (más rápido y barato).
    ...(i === allowedTools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
  }));

  // Historial: solo si la conversación es del propio usuario y negocio.
  let priorMessages: StoredMessage[] = [];
  let conversId: string | null = null;
  if (requestedConv) {
    const { data: conv } = await supabase
      .from('rodaai_conversations')
      .select('id, messages')
      .eq('id', requestedConv)
      .eq('user_id', context.userId)
      .eq('business_id', businessContext.businessId)
      .maybeSingle();
    if (conv) {
      conversId = conv.id;
      priorMessages = ((conv.messages as StoredMessage[]) ?? []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim());
    }
  }

  const extras = await loadExtras(businessContext, body.page);
  const system: Anthropic.Messages.TextBlockParam[] = [
    { type: 'text', text: buildRodaAISystemPrompt(businessContext, extras), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: buildRodaAITurnContext(extras) },
  ];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: Record<string, unknown>) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      const toolsUsed: Array<{ name: string; params: unknown }> = [];
      let fullResponse = '';

      try {
        if (!conversId) {
          const { data: newConv, error } = await supabase
            .from('rodaai_conversations')
            .insert({
              business_id: businessContext.businessId,
              user_id: context.userId,
              category: businessContext.category,
              title: message.substring(0, 60),
              messages: [],
            })
            .select('id')
            .single();
          if (error) console.error('[RodaAI] Error creando conversación:', error.message);
          conversId = newConv?.id ?? null;
        }
        send({ type: 'start', conversationId: conversId });

        // Historia previa (alternando roles, empezando por user) + nuevo mensaje.
        const history = priorMessages.slice(-HISTORY);
        while (history.length && history[0].role !== 'user') history.shift();
        const messages: Anthropic.Messages.MessageParam[] = [
          ...history.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: message },
        ];

        for (let step = 0; step < MAX_STEPS; step++) {
          const last = step === MAX_STEPS - 1;
          let startedThisStep = false;
          const s = anthropic.messages.stream({
            model: MODEL,
            max_tokens: 2048,
            system,
            tools,
            // En el último paso se obliga a responder con texto (nunca terminar en silencio).
            ...(last ? { tool_choice: { type: 'none' as const } } : {}),
            messages,
          });
          s.on('text', (delta) => {
            if (!startedThisStep && fullResponse && !fullResponse.endsWith('\n')) {
              fullResponse += '\n\n';
              send({ type: 'delta', text: '\n\n' });
            }
            startedThisStep = true;
            fullResponse += delta;
            send({ type: 'delta', text: delta });
          });
          const final = await s.finalMessage();

          const toolUses = final.content.filter((b): b is Anthropic.Messages.ToolUseBlock => b.type === 'tool_use');
          if (!toolUses.length || final.stop_reason !== 'tool_use') break;

          const results: Anthropic.Messages.ToolResultBlockParam[] = [];
          for (const block of toolUses) {
            const tool = allowedTools.find((t) => t.name === block.name);
            send({ type: 'status', text: `${TOOL_STATUS[block.name] ?? 'Consultando datos'}…` });
            let content: string;
            let isError = false;
            try {
              if (!tool) throw new Error('Herramienta no disponible');
              const params = (block.input ?? {}) as Record<string, string | number | boolean>;
              const result = await tool.execute(businessContext, params);
              content = JSON.stringify(result).slice(0, 60_000);
              toolsUsed.push({ name: block.name, params });
              await supabase.from('rodaai_tool_logs').insert({
                business_id: businessContext.businessId,
                user_id: context.userId,
                tool_name: block.name,
                category: businessContext.category,
                user_role: businessContext.userRole,
                params,
                result_size: content.length,
              });
            } catch (err) {
              content = `Error: ${err instanceof Error ? err.message : String(err)}`;
              isError = true;
              console.error(`[RodaAI] Tool ${block.name} error:`, content);
            }
            results.push({ type: 'tool_result', tool_use_id: block.id, content, ...(isError ? { is_error: true } : {}) });
          }
          messages.push({ role: 'assistant', content: final.content });
          messages.push({ role: 'user', content: results });
        }

        if (!fullResponse.trim()) {
          fullResponse = 'No logré armar una respuesta esta vez. ¿Puedes reformular la pregunta?';
          send({ type: 'delta', text: fullResponse });
        }

        if (conversId) {
          const now = new Date().toISOString();
          const updated: StoredMessage[] = [
            ...priorMessages,
            { role: 'user', content: message, timestamp: now },
            { role: 'assistant', content: fullResponse, timestamp: now, toolsUsed },
          ];
          const { error } = await supabase
            .from('rodaai_conversations')
            .update({ messages: updated, updated_at: now })
            .eq('id', conversId)
            .eq('user_id', context.userId);
          if (error) console.error('[RodaAI] Error guardando conversación:', error.message);
        }
        send({ type: 'done', conversationId: conversId, toolsUsed });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[RodaAI] Error:', msg);
        send({
          type: 'error',
          error: msg.includes('credit balance is too low')
            ? 'RodaAI no está disponible temporalmente. Contacta al administrador de la plataforma.'
            : 'Tuve un problema al responder. Intenta de nuevo en un momento.',
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
