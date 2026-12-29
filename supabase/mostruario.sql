-- Mostruário creators: caixa única (MOSTRUARIO-ORION), pedidos MC-00001 e saldo próprio.
-- O Painel de Envios chama as funções abaixo com o usuário de leitura que já existe.
-- Aqui nunca entram CPF, telefone nem endereço: só nome, cidade e UF.
-- Pode rodar mais de uma vez.

create table if not exists public.mostruario_movs (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('entrada','ajuste','baixa','estorno')),
  qtd integer not null check (qtd <> 0),
  pedido text,
  motivo text,
  por text,
  criado_em timestamptz not null default now()
);
create index if not exists mostruario_movs_pedido on public.mostruario_movs (pedido) where pedido is not null;
alter table public.mostruario_movs enable row level security;   -- sem política: só as funções leem e gravam
revoke all on public.mostruario_movs from anon, authenticated;

insert into public.products (id, data)
values ('MOSTRUARIO-ORION', jsonb_build_object('code','MOSTRUARIO-ORION','name','CAIXA MOSTRUÁRIO ORION','ean','2090000000016','loc','','mostruario',true))
on conflict (id) do nothing;

-- Baixa quando o Picking marca pronto; estorno quando o pedido é excluído. Compara com o que já foi
-- lançado para o pedido, então repetir ou reabrir a separação não lança duas vezes.
create or replace function public.mostruario_baixa() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare alvo integer; atual integer; s text := new.data->>'status';
begin
  if s in ('pronto_envio','enviado') and coalesce(new.data->>'semPecas','false') <> 'true' then alvo := -1;
  elsif s = 'excluido' then alvo := 0;
  else return null; end if;
  select coalesce(sum(qtd),0) into atual from mostruario_movs where pedido = new.id;
  if alvo <> atual then
    insert into mostruario_movs (tipo, qtd, pedido) values (case when alvo < atual then 'baixa' else 'estorno' end, alvo - atual, new.id);
  end if;
  return null;
end $$;
drop trigger if exists mostruario_baixa on public.orders;
create trigger mostruario_baixa after insert or update of data on public.orders
  for each row when (new.data->>'canal' = 'mostruario') execute function public.mostruario_baixa();

create or replace function public.mostruario_pode() returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (coalesce(app_role(),'') = 'leitura' or 'admin' = any(app_roles())) then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
end $$;

create or replace function public.mostruario_criar(p_numero text, p_cliente text, p_cidade text, p_uf text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare agora bigint := (extract(epoch from clock_timestamp())*1000)::bigint; p jsonb; n integer; st text;
begin
  perform mostruario_pode();
  if p_numero !~ '^MC-[0-9]{5,}$' then raise exception 'número inválido'; end if;
  select data into p from products where id = 'MOSTRUARIO-ORION';
  if p is null then raise exception 'produto MOSTRUARIO-ORION não cadastrado'; end if;
  insert into orders (id, data) values (p_numero, jsonb_build_object(
    'id', p_numero, 'num', p_numero, 'client', left(btrim(p_cliente),80),
    'city', upper(left(btrim(p_cidade),40)) || ' - ' || upper(left(btrim(p_uf),2)),
    'canal','mostruario','mode','total','modeCom','total','v2',true,'remessa',1,'status','aguardando',
    'transportadora','Correios','total',0,'createdAt',agora,'createdBy','',
    'items', jsonb_build_array(jsonb_build_object('code','MOSTRUARIO-ORION','name',p->>'name','ean',coalesce(p->>'ean',''),
      'un','UN','qty',1,'price',0,'loc',coalesce(p->>'loc',''),'qtyEnc',0,'eta','')),
    'hist', '[]'::jsonb))
  on conflict (id) do nothing;
  get diagnostics n = row_count;
  select data->>'status' into st from orders where id = p_numero;
  return jsonb_build_object('numero', p_numero, 'status', st, 'criado', n = 1);
end $$;

create or replace function public.mostruario_cancelar(p_numero text, p_motivo text, p_por text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare agora bigint := (extract(epoch from clock_timestamp())*1000)::bigint; d jsonb;
begin
  perform mostruario_pode();
  select data into d from orders where id = p_numero and data->>'canal' = 'mostruario' for update;
  if d is null then return jsonb_build_object('numero', p_numero, 'encontrado', false, 'caixa_estornada', false); end if;
  if d->>'status' <> 'excluido' then
    update orders set data = data || jsonb_build_object('status','excluido','deletedAt',agora,'deletedBy','',
      'deleteReason', left('Cancelado por ' || coalesce(nullif(btrim(p_por),''),'Carteira de Criadores') || ': ' || coalesce(nullif(btrim(p_motivo),''),'sem motivo'), 300),
      'trayStatus', case when coalesce(data->>'tray','') <> '' then 'livre' else coalesce(data->>'trayStatus','') end) where id = p_numero;
  end if;
  return jsonb_build_object('numero', p_numero, 'encontrado', true, 'caixa_estornada',
    exists (select 1 from mostruario_movs where pedido = p_numero and tipo = 'estorno'));
end $$;

create or replace function public.mostruario_estoque() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform mostruario_pode();
  return jsonb_build_object(
    'saldo', (select coalesce(sum(qtd),0) from mostruario_movs),
    'movimentos', (select coalesce(jsonb_agg(to_jsonb(m) order by m.id desc),'[]'::jsonb)
                   from (select id,tipo,qtd,pedido,motivo,por,criado_em from mostruario_movs order by id desc limit 10) m));
end $$;

create or replace function public.mostruario_entrada(p_qtd integer, p_motivo text, p_por text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  perform mostruario_pode();
  if p_qtd is null or p_qtd = 0 or abs(p_qtd) > 5000 then raise exception 'quantidade inválida'; end if;
  insert into mostruario_movs (tipo, qtd, motivo, por)
  values (case when p_qtd > 0 then 'entrada' else 'ajuste' end, p_qtd, nullif(left(btrim(p_motivo),120),''), nullif(left(btrim(p_por),80),''));
  return mostruario_estoque();
end $$;

revoke all on function public.mostruario_baixa() from public, anon, authenticated;
revoke all on function public.mostruario_pode() from public, anon, authenticated;
revoke all on function public.mostruario_criar(text,text,text,text) from public, anon;
revoke all on function public.mostruario_cancelar(text,text,text) from public, anon;
revoke all on function public.mostruario_estoque() from public, anon;
revoke all on function public.mostruario_entrada(integer,text,text) from public, anon;
grant execute on function public.mostruario_criar(text,text,text,text), public.mostruario_cancelar(text,text,text),
  public.mostruario_estoque(), public.mostruario_entrada(integer,text,text) to authenticated;
