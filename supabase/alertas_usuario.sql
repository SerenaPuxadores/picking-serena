-- Permissão por usuário para ver Gestão > Alertas sem ser Administrador (Usuários > "Pode ver os Alertas da Gestão")
alter table public.profiles add column if not exists alertas boolean not null default false;
create or replace function public.app_alertas() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select alertas from public.profiles where id = auth.uid() and active), false)
$$;
revoke all on function public.app_alertas() from public, anon;
grant execute on function public.app_alertas() to authenticated;
drop policy if exists ean_pendencias_select on public.ean_pendencias;
create policy ean_pendencias_select on public.ean_pendencias for select to authenticated
  using ((select public.app_roles()) && array['admin','supervisor','estoque'] or (select public.app_alertas()));
create or replace function public.ean_pendencia_ok(p_codigo text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  if not (app_roles() && array['admin','supervisor','estoque'] or app_alertas()) then raise exception 'Sem acesso.'; end if;
  update ean_pendencias set resolvido_em = now(), resolvido_por = auth.uid() where codigo = p_codigo and resolvido_em is null;
  get diagnostics n = row_count; return n;
end $$;
