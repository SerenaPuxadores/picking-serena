-- Rastreio do estoque por local · dez/2026
-- 4 tabelas novas e 1 função. Não altera nenhuma tabela existente.
-- A colmeia (endereço de picking do produto) não tem saldo gravado: tudo o que não está
-- no Recebimento nem numa posição de reposição está na colmeia do produto.
-- estoque_locais       : endereços de reposição (REP-A-01 = prateleira A, posição 01)
-- estoque_saldos       : peças por local (REC = recebimento, REP-… = reposição)
-- estoque_movs         : histórico de cada movimentação (rastreio)
-- estoque_colmeia_vazia: colmeias que o separador encontrou vazias (aviso de repor)

create table if not exists public.estoque_locais (
  endereco text primary key check (endereco ~ '^REP-[A-Z0-9]{1,3}-[0-9]{2,3}$'),
  prateleira text not null,
  posicao int not null,
  obs text,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.estoque_saldos (
  local text not null,
  sku text not null,
  qtd int not null check (qtd > 0),
  por uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (local, sku)
);
create index if not exists estoque_saldos_sku on public.estoque_saldos (sku);

create table if not exists public.estoque_movs (
  id bigint generated always as identity primary key,
  sku text not null,
  qtd int not null check (qtd > 0),
  de text not null,
  para text not null,
  tipo text not null check (tipo in ('nf','reg','mov','sep','ajuste')),
  endereco text,      -- colmeia envolvida (ex.: R4-LA-BIN-5.P)
  ref text,           -- NF, pedido...
  por uuid default auth.uid(),
  em timestamptz not null default now()
);
create index if not exists estoque_movs_sku on public.estoque_movs (sku, em desc);
create index if not exists estoque_movs_em on public.estoque_movs (em desc);

create table if not exists public.estoque_colmeia_vazia (
  sku text primary key,
  endereco text,
  por uuid default auth.uid(),
  em timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['estoque_locais','estoque_saldos','estoque_colmeia_vazia'] loop
    execute format('drop trigger if exists zz_updated_at on public.%I', t);
    execute format('create trigger zz_updated_at before insert or update on public.%I for each row execute function public.marca_updated_at()', t);
  end loop; end $$;

-- não deixa apagar um endereço de reposição que ainda tem peças
create or replace function public.estoque_local_vazio() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.estoque_saldos where local = old.endereco) then
    raise exception 'LOCAL_COM_PECAS';
  end if;
  return old;
end $$;
drop trigger if exists estoque_local_vazio on public.estoque_locais;
create trigger estoque_local_vazio before delete on public.estoque_locais for each row execute function public.estoque_local_vazio();

-- acesso: todos com nível leem; saldos e histórico só mudam pela função estoque_mover
alter table public.estoque_locais enable row level security;
alter table public.estoque_saldos enable row level security;
alter table public.estoque_movs enable row level security;
alter table public.estoque_colmeia_vazia enable row level security;
do $$ declare t text; begin
  foreach t in array array['estoque_locais','estoque_saldos','estoque_movs','estoque_colmeia_vazia'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select using ((select public.app_role()) is not null)', t||'_select', t);
  end loop; end $$;
drop policy if exists estoque_locais_insert on public.estoque_locais;
create policy estoque_locais_insert on public.estoque_locais for insert with check ((select public.app_roles()) && array['admin','supervisor','estoque']);
drop policy if exists estoque_locais_update on public.estoque_locais;
create policy estoque_locais_update on public.estoque_locais for update using ((select public.app_roles()) && array['admin','supervisor','estoque']) with check ((select public.app_roles()) && array['admin','supervisor','estoque']);
drop policy if exists estoque_locais_delete on public.estoque_locais;
create policy estoque_locais_delete on public.estoque_locais for delete using ((select public.app_roles()) && array['admin','supervisor','estoque']);
-- o separador marca a colmeia vazia; quem repõe tira o aviso
drop policy if exists estoque_colmeia_vazia_insert on public.estoque_colmeia_vazia;
create policy estoque_colmeia_vazia_insert on public.estoque_colmeia_vazia for insert with check ((select public.app_role()) is not null);
drop policy if exists estoque_colmeia_vazia_update on public.estoque_colmeia_vazia;
create policy estoque_colmeia_vazia_update on public.estoque_colmeia_vazia for update using ((select public.app_role()) is not null) with check ((select public.app_role()) is not null);
drop policy if exists estoque_colmeia_vazia_delete on public.estoque_colmeia_vazia;
create policy estoque_colmeia_vazia_delete on public.estoque_colmeia_vazia for delete using ((select public.app_role()) is not null);

-- Movimentação: tira do local de origem e põe no de destino, numa transação só.
-- Locais: NF (entrada pela nota), REC, COL (colmeia do produto), REP-…, SEP (saída na separação), AJ (ajuste)
create or replace function public.estoque_mover(p_sku text, p_qtd int, p_de text, p_para text, p_tipo text, p_endereco text default null, p_ref text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r text[] := public.app_roles(); tem int;
begin
  if r is null or not (r && array['admin','supervisor','estoque','separador','conferente','compras']) then raise exception 'SEM_PERMISSAO'; end if;
  if p_tipo = 'ajuste' and not (r && array['admin','supervisor','estoque']) then raise exception 'SEM_PERMISSAO'; end if;
  if coalesce(p_qtd,0) <= 0 then raise exception 'QTD_INVALIDA'; end if;
  if p_de = p_para then raise exception 'MESMO_LOCAL'; end if;
  if p_tipo not in ('nf','reg','mov','sep','ajuste') then raise exception 'TIPO_INVALIDO'; end if;
  if not (p_de in ('NF','REC','COL','AJ') or p_de like 'REP-%') or not (p_para in ('REC','COL','SEP','AJ') or p_para like 'REP-%') then raise exception 'LOCAL_INVALIDO'; end if;
  if p_para like 'REP-%' and not exists (select 1 from public.estoque_locais where endereco = p_para) then raise exception 'LOCAL_NAO_CADASTRADO'; end if;
  if p_de = 'REC' or p_de like 'REP-%' then
    select qtd into tem from public.estoque_saldos where local = p_de and sku = p_sku for update;
    if coalesce(tem,0) < p_qtd then raise exception 'SALDO_INSUFICIENTE:%', coalesce(tem,0); end if;
    if tem = p_qtd then delete from public.estoque_saldos where local = p_de and sku = p_sku;
    else update public.estoque_saldos set qtd = qtd - p_qtd, por = auth.uid() where local = p_de and sku = p_sku; end if;
  end if;
  if p_para = 'REC' or p_para like 'REP-%' then
    insert into public.estoque_saldos (local, sku, qtd, por) values (p_para, p_sku, p_qtd, auth.uid())
      on conflict (local, sku) do update set qtd = public.estoque_saldos.qtd + excluded.qtd, por = auth.uid();
  end if;
  if p_para = 'COL' then delete from public.estoque_colmeia_vazia where sku = p_sku; end if;
  insert into public.estoque_movs (sku, qtd, de, para, tipo, endereco, ref) values (p_sku, p_qtd, p_de, p_para, p_tipo, p_endereco, p_ref);
  return (select coalesce(jsonb_object_agg(local, qtd), '{}'::jsonb) from public.estoque_saldos where sku = p_sku);
end $$;
revoke all on function public.estoque_mover(text,int,text,text,text,text,text) from public, anon;
grant execute on function public.estoque_mover(text,int,text,text,text,text,text) to authenticated;

-- tempo real
do $$ declare t text; begin
  foreach t in array array['estoque_locais','estoque_saldos','estoque_movs','estoque_colmeia_vazia'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop; end $$;
