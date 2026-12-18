import { NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { withRodaAIContext } from '../context';
import { createGymAdminClient } from '@/app/api/gym/_helpers';
import { buildRodaAISystemPrompt } from '@/lib/rodaai-prompt';
import { getRodaAIBusinessContext } from '@/lib/rodaai-business';
import { GYM_TOOLS } from '@/lib/rodaai-tools-gym';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Un cliente solo puede consultar SU propia información. El resto de herramientas
// (listar clientes, alertas del negocio, cambiar rutinas…) son exclusivas del entrenador.
const CLIENT_TOOLS = new Set(['get_client_profile', 'get_active_routines', 'get_workout_history']);

/**
 * POST /api/gym/rodaai/chat
 * Endpoint con Claude API real + tool use.
 * Retorna JSON (streaming SSE en Fase 2).
 */
export async function POST(request: NextRequest) {
  return withRodaAIContext(request, async (context, body) => {
    const { message, conversationId } = body as { message: string; conversationId?: string };

    if (!message?.trim()) throw new Error('Message is required');

    const businessContext = await getRodaAIBusinessContext(context.userId);
    const systemPrompt = buildRodaAISystemPrompt(businessContext);

    const allowedTools = GYM_TOOLS.filter((t) => businessContext.userRole === 'trainer' || CLIENT_TOOLS.has(t.name));
    const tools = allowedTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema,
    }));

    const supabase = createGymAdminClient();

    const isNewConversation = !conversationId;
    let conversId = conversationId;
    let priorMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    if (isNewConversation) {
      const { data: newConv, error: convInsertError } = await supabase
        .from('rodaai_conversations')
        .insert({
          business_id: businessContext.businessId,
          user_id: context.userId,
          category: businessContext.category,
          title: message.substring(0, 50),
          messages: [{ role: 'user', content: message, timestamp: new Date().toISOString() }],
        })
        .select('id')
        .single();
      if (convInsertError) console.error('[RodaAI] Error creating conversation:', convInsertError.message);
      conversId = newConv?.id;
    } else {
      // Solo el autor puede continuar su conversación.
      const { data: conv } = await supabase
        .from('rodaai_conversations')
        .select('messages')
        .eq('id', conversId)
        .eq('user_id', context.userId)
        .eq('business_id', businessContext.businessId)
        .maybeSingle();
      if (!conv) throw new Error('Conversación no encontrada');
      const stored = (conv?.messages as Array<{ role: string; content: string }>) ?? [];
      priorMessages = stored.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    }

    // Historia previa + nuevo mensaje del usuario
    let messages: Anthropic.Messages.MessageParam[] = [
      ...priorMessages,
      { role: 'user', content: message },
    ];
    let fullResponse = '';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const toolsUsed: Array<{ name: string; params: any }> = [];

    // Agentic loop — máximo 5 iteraciones
    try {
    for (let i = 0; i < 5; i++) {
      const response = await anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        system: systemPrompt,
        tools: tools as Anthropic.Messages.Tool[],
        messages,
      });

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];
      let hasToolUse = false;

      for (const block of response.content) {
        if (block.type === 'text') {
          fullResponse += block.text;
        } else if (block.type === 'tool_use') {
          hasToolUse = true;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const toolParams = block.input as Record<string, any>;
          const tool = allowedTools.find((t) => t.name === block.name);
          if (!tool) throw new Error(`Tool ${block.name} not found`);

          let toolResultContent: string;
          let isError = false;

          try {
            const result = await tool.execute(businessContext, toolParams);
            toolResultContent = JSON.stringify(result);
            toolsUsed.push({ name: block.name, params: toolParams });

            await supabase.from('rodaai_tool_logs').insert({
              business_id: businessContext.businessId,
              user_id: context.userId,
              tool_name: block.name,
              category: businessContext.category,
              user_role: businessContext.userRole,
              params: toolParams,
              result_size: toolResultContent.length,
            });
          } catch (err) {
            toolResultContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
            isError = true;
            console.error(`[RodaAI] Tool ${block.name} error:`, toolResultContent);
          }

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: toolResultContent,
            ...(isError ? { is_error: true } : {}),
          });
        }
      }

      // Un solo push del mensaje assistant + todos sus tool_results juntos
      if (hasToolUse) {
        messages.push({ role: 'assistant', content: response.content });
        messages.push({ role: 'user', content: toolResults });
      }

      if (response.stop_reason === 'end_turn') break;
    }
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : String(err);
      if (errMessage.includes('credit balance is too low')) {
        console.error('[RodaAI] Anthropic credit exhausted:', errMessage);
        throw new Error('RodaAI no está disponible temporalmente. Por favor contacta al administrador de la plataforma.');
      }
      throw err;
    }

    // Persistir respuesta en la conversación
    if (conversId) {
      let updatedMessages: unknown[];

      if (isNewConversation) {
        // INSERT ya guardó el primer user message; solo agregar la respuesta del assistant
        const { data: conv } = await supabase
          .from('rodaai_conversations')
          .select('messages')
          .eq('id', conversId)
          .eq('user_id', context.userId)
          .maybeSingle();
        updatedMessages = [
          ...((conv?.messages as unknown[]) ?? []),
          { role: 'assistant', content: fullResponse, timestamp: new Date().toISOString(), toolsUsed },
        ];
      } else {
        // Usar el historial ya cargado + este turno completo (user + assistant)
        updatedMessages = [
          ...priorMessages,
          { role: 'user', content: message, timestamp: new Date().toISOString() },
          { role: 'assistant', content: fullResponse, timestamp: new Date().toISOString(), toolsUsed },
        ];
      }

      const { error: convUpdateError } = await supabase
        .from('rodaai_conversations')
        .update({ messages: updatedMessages, updated_at: new Date().toISOString() })
        .eq('id', conversId)
        .eq('user_id', context.userId);
      if (convUpdateError) console.error('[RodaAI] Error updating conversation:', convUpdateError.message);
    }

    return { ok: true, message: fullResponse, conversationId: conversId, toolsUsed };
  });
}
