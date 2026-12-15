-- Conferência por digitação só com a senha de liberação do gestor + motivo.
-- Cada liberação vira uma linha em ean_pendencias: Gestão > Alertas > "Produtos para cadastrar EAN".
create table if not exists public.ean_pendencias (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  codigo text not null, nome text not null default '', ean text not null default '',
  digitado text not null default '', motivo text not null, tela text not null default '',
  pedido_id text not null default '', pedido_num text not null default '',
  usuario uuid, resolvido_em timestamptz, resolvido_por uuid
);
create index if not exists ean_pendencias_abertas on public.ean_pendencias (criado_em desc) where resolvido_em is null;
alter table public.ean_pendencias enable row level security;
revoke all on public.ean_pendencias from anon, authenticated;
grant select on public.ean_pendencias to authenticated;
drop policy if exists ean_pendencias_select on public.ean_pendencias;
create policy ean_pendencias_select on public.ean_pendencias for select to authenticated
  using ((select public.app_roles()) && array['admin','supervisor','estoque']);

-- confere a senha e grava o motivo numa operação só: sem a senha certa, nada é gravado
create or replace function public.liberacao_digitacao(p_senha text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if length(trim(coalesce(p_dados->>'motivo',''))) < 3 then return jsonb_build_object('ok',false,'error','Informe o motivo.'); end if;
  if coalesce(p_dados->>'codigo','') = '' then return jsonb_build_object('ok',false,'error','Produto não informado.'); end if;
  r := liberacao_check(p_senha);
  if not coalesce((r->>'ok')::boolean, false) then return r; end if;
  insert into ean_pendencias(codigo, nome, ean, digitado, motivo, tela, pedido_id, pedido_num, usuario)
  values (left(p_dados->>'codigo',60), left(coalesce(p_dados->>'nome',''),200), left(coalesce(p_dados->>'ean',''),40), left(coalesce(p_dados->>'digitado',''),60),
    left(trim(p_dados->>'motivo'),300), left(coalesce(p_dados->>'tela',''),40), left(coalesce(p_dados->>'pedido_id',''),60), left(coalesce(p_dados->>'pedido_num',''),60), auth.uid());
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.ean_pendencia_ok(p_codigo text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  if not (app_roles() && array['admin','supervisor','estoque']) then raise exception 'Sem acesso.'; end if;
  update ean_pendencias set resolvido_em = now(), resolvido_por = auth.uid() where codigo = p_codigo and resolvido_em is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.liberacao_digitacao(text,jsonb), public.ean_pendencia_ok(text) from public, anon;
grant execute on function public.liberacao_digitacao(text,jsonb), public.ean_pendencia_ok(text) to authenticated;
