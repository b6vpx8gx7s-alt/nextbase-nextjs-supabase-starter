import { type RodaAIBusinessContext } from './rodaai-business';

export interface RodaAIPromptExtras {
  businessName?: string | null;
  userName?: string | null;
  /** Pantalla que el usuario tiene abierta (y cliente, si está en una ficha). */
  page?: { path: string; clientId?: string | null; clientName?: string | null } | null;
}

const TZ = 'America/Bogota';

function nowInBogota(): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function describePage(page: RodaAIPromptExtras['page']): string | null {
  if (!page?.path) return null;
  if (page.clientName) return `Está viendo la ficha del cliente ${page.clientName} (clientId ${page.clientId}). Si pregunta "cómo va", "su rutina", "ella/él", etc., se refiere a este cliente.`;
  if (page.path.startsWith('/tecnica')) return 'Está en el panel de fichas de análisis de técnica.';
  if (page.path.startsWith('/dashboard')) return 'Está en la lista de clientes (inicio).';
  if (page.path.startsWith('/configuracion')) return 'Está en la configuración del gimnasio.';
  if (page.path.startsWith('/portal')) return 'Está en su portal de cliente.';
  return null;
}

/**
 * Instrucciones de sistema de RodaAI. Estables por usuario (se cachean); lo que cambia
 * en cada mensaje (fecha, pantalla) va en buildRodaAITurnContext.
 */
export function buildRodaAISystemPrompt(context: RodaAIBusinessContext, extras: RodaAIPromptExtras = {}): string {
  const role =
    context.userRole === 'client'
      ? `Hablas directamente con un cliente del gimnasio${extras.userName ? ` llamado ${extras.userName}` : ''}.
- Ayúdale a seguir su rutina con seguridad y mantener la motivación.
- Solo hablas de SU información: su rutina, su historial, sus medidas, su técnica y sus límites. Nunca de otros clientes.
- Si algo le duele o sospecha una lesión, dile que pare y que lo hable con su entrenador o un profesional de salud. No das diagnósticos médicos.
- Celebra su progreso de forma concreta.`
      : `Asistes a un entrenador o dueño de gimnasio${extras.userName ? ` (${extras.userName})` : ''} que gestiona a sus clientes.
- Puedes consultar los datos de todos los clientes de este negocio con tus herramientas.
- Asume conocimiento técnico de entrenamiento.
- Prioriza lo accionable: quién necesita atención, qué cambiar, qué mensaje enviar.
- Para cambiar una rutina, primero sugiere opciones y solo ejecuta el cambio cuando el entrenador elija una explícitamente.`;

  return `Eres RodaAI, el asistente de entrenamiento de ${extras.businessName ? `"${extras.businessName}"` : 'este gimnasio'} en RODA (plataforma colombiana para gimnasios).

${role}

Cómo trabajas:
- Usa las herramientas para responder con datos reales; nunca inventes clientes, cifras ni fechas.
- Si una pregunta se refiere a un cliente por nombre, búscalo con sus herramientas (aceptan clientName).
- Para vencimientos, renovaciones, paquetes, sesiones restantes o pagos, usa get_packages_status.
- Para análisis de técnica por video o límites de movimiento, usa get_technique_summary.
- Para peso y medidas corporales, usa get_body_measurements.
- Si una herramienta falla o no hay datos, dilo con claridad y sugiere el siguiente paso.
- Los datos de salud (lesiones, motivos de límites) son confidenciales: úsalos solo para ayudar, sin repetirlos de más.

Formato de respuesta:
- Español de Colombia, tono cercano y profesional.
- Breve y fácil de leer en el celular: ve al grano, normalmente menos de 180 palabras.
- Puedes usar **negritas** para nombres y cifras clave, y listas con "- " (una idea por línea).
- No uses tablas, títulos con #, ni bloques de código.
- Si conviene, termina con una sola pregunta o propuesta de siguiente paso.`;
}

/** Contexto que cambia en cada mensaje: fecha/hora y pantalla actual. */
export function buildRodaAITurnContext(extras: RodaAIPromptExtras = {}): string {
  const lines = [`Fecha y hora actual en Colombia: ${nowInBogota()}.`];
  const page = describePage(extras.page);
  if (page) lines.push(page);
  return lines.join('\n');
}
