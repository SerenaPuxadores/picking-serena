-- Guardião do Estoque · tela (dez/2026). Tabela nova; não altera nenhuma existente.
-- id: radar (última leitura da AdSomos) · config (ajustes) · fila (produtos pedidos pelo gestor) · indicios (resolvidos)
create table if not exists public.guardiao (
  id text primary key check (id in ('radar','config','fila','indicios')),
  dados jsonb not null default '{}',
  por uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.guardiao enable row level security;
-- só Administrador e Supervisor: quem conta às cegas não pode ler o motivo nem o saldo daqui
drop policy if exists guardiao_select on public.guardiao;
create policy guardiao_select on public.guardiao for select using ((select public.app_roles()) && array['admin','supervisor']);
drop policy if exists guardiao_insert on public.guardiao;
create policy guardiao_insert on public.guardiao for insert with check ((select public.app_roles()) && array['admin','supervisor']);
drop policy if exists guardiao_update on public.guardiao;
create policy guardiao_update on public.guardiao for update using ((select public.app_roles()) && array['admin','supervisor']) with check ((select public.app_roles()) && array['admin','supervisor']);
drop trigger if exists zz_updated_at on public.guardiao;
create trigger zz_updated_at before insert or update on public.guardiao for each row execute function public.marca_updated_at();
do $$ begin alter publication supabase_realtime add table public.guardiao; exception when duplicate_object then null; end $$;
