import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppSidebar } from './app-sidebar';
import { RodaAIPanel } from '@/components/RodaAIPanel';
import { getRodaAIBusinessContext, type RodaAIBusinessContext } from '@/lib/rodaai-business';
import { createSupabaseClient } from '@/supabase-clients/server';
import { createAdminClient } from '@/supabase-clients/admin';
import { SessionGate } from '@/components/SessionGate';

async function AuthGuard({ children }: { children: ReactNode }) {
  const supabase = await createSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;
  if (!user) {
    redirect('/login');
  }

  const admin = createAdminClient();
  const [profileRes, employeeRes] = await Promise.all([
    admin.from('profiles').select('business_id').eq('user_id', user!.id).maybeSingle(),
    admin.from('employee_auth').select('employee_id').eq('user_id', user!.id).maybeSingle(),
  ]);

  const businessId = profileRes.data?.business_id;
  const isGymUser = !!businessId || !!employeeRes.data?.employee_id;

  if (!isGymUser) {
    const { data: clientLink } = await admin
      .from('gym_client_users')
      .select('gym_client_id')
      .eq('auth_user_id', user!.id)
      .maybeSingle();

    redirect(clientLink ? '/portal' : '/login');
  }

  if (businessId) {
    const { data: svc } = await admin
      .from('business_services')
      .select('service')
      .eq('business_id', businessId)
      .eq('service', 'gym')
      .maybeSingle();
    if (!svc) redirect('/login');
  }

  return <SessionGate>{children}</SessionGate>;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const supabase = await createSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;
  let rodaaiContext: RodaAIBusinessContext | null = null;
  if (user) {
    try {
      rodaaiContext = await getRodaAIBusinessContext(user.id);
    } catch {
      // Sin contexto válido: panel no se muestra
    }
  }

  return (
    <>
      {/* Celular: barra superior + contenido en columna. Escritorio: menú lateral. 100dvh evita que Safari corte la pantalla. */}
      <div className="flex h-[100dvh] flex-col md:h-screen md:flex-row">
        <AppSidebar />
        <main className="min-h-0 min-w-0 flex-1 overflow-auto">
          <AuthGuard>{children}</AuthGuard>
        </main>
      </div>
      {rodaaiContext && <RodaAIPanel context={rodaaiContext} />}
    </>
  );
}
