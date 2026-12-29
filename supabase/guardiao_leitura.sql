-- Guardião do Estoque · leitura da AdSomos pelo programa Monitor AdSomos (dez/2026)
-- Tabelas no esquema private: ninguém lê pelo app; a tela usa só a linha 'radar' de public.guardiao.
create table if not exists private.gd_saldos (sku text primary key, nome text, fisico numeric not null default 0, reservado numeric not null default 0, ult date, em timestamptz not null default now());
create table if not exists private.gd_movs (chave text primary key, sku text not null, data date not null, hora timestamp not null, entra boolean not null, qtd numeric not null, antes numeric, op text, serie text, nota text, lido_em timestamptz not null default now());
create index if not exists gd_movs_sku on private.gd_movs (sku, hora);
create index if not exists gd_movs_data on private.gd_movs (data);
create table if not exists private.gd_cancel (pv bigint, sku text, em date not null, qtd numeric not null, primary key (pv, sku));
create table if not exists private.gd_abertas (pv bigint primary key);

-- Monta o radar a partir do que foi lido + Picking (endereços, pedidos e contagens)
create or replace function private.guardiao_recalcula() returns void language plpgsql security definer set search_path to '' as $f$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; ant jsonb; r jsonb; v_ind jsonb; v_div jsonb;
begin
  select dados into ant from public.guardiao where id = 'radar';
  create temp table gd_p on commit drop as
    select p.id sku, coalesce(p.data->>'ean','') ean, s.fisico, s.reservado, s.ult
      from public.products p left join private.gd_saldos s on s.sku = p.id
     where coalesce(p.data->>'loc','') <> '' and p.id <> 'MOSTRUARIO-ORION'; -- a caixa de mostruário não existe na AdSomos

  with i as (
    -- ajuste manual e, em até 3 dias, uma saída da mesma quantidade: a peça foi baixada duas vezes
    select distinct on (a.sku) 'dup-'||a.chave id, 3 n, a.sku, 'Saldo baixado duas vezes' t, 'Ajuste e nota de '||(-a.qtd)::float8||' peças' s,
      jsonb_build_array(jsonb_build_array('Ajuste manual', a.qtd::float8||' em '||to_char(a.hora,'DD/MM "às" HH24:MI')), jsonb_build_array('Nota '||coalesce(m.nota,''), '-'||m.qtd::float8||' em '||to_char(m.hora,'DD/MM "às" HH24:MI'))) d,
      'Conferir e, se confirmar, devolver +'||(-a.qtd)::float8||' no Gerentec' f
      from private.gd_movs a join private.gd_movs m on m.sku = a.sku and not m.entra and m.qtd = -a.qtd and m.hora > a.hora and m.hora < a.hora + interval '3 days'
     where a.op = '000002' and a.qtd <= -2 and a.hora > hoje - 15 and a.sku in (select sku from gd_p)
     order by a.sku, a.hora desc)
  , o as (
    -- separada no Picking há 3 dias ou mais e ainda Conferida na AdSomos
    select b.pv, x.data, to_timestamp(coalesce(nullif(x.data->>'sentAt',''), nullif(x.data->>'atMesaAt',''), x.data->>'pickedAt')::numeric/1000) quando
      from private.gd_abertas b join public.orders x on x.id = 'PV-'||b.pv
     where x.data->>'status' in ('pronto_envio','enviado') and coalesce(nullif(x.data->>'sentAt',''), nullif(x.data->>'atMesaAt',''), x.data->>'pickedAt') ~ '^\d+(\.\d+)?$'
       and not exists (select 1 from jsonb_array_elements(x.data->'items') z where coalesce(nullif(z->>'qtyEnc',''),'0')::numeric > 0))
  , nf as (
    select 'nf-'||o.pv id, case when now()-quando < interval '15 days' then 3 else 2 end n, it.sku, 'Separada e não faturada' t,
      'PV-'||o.pv||', '||it.pcs::float8||' peças há '||extract(day from now()-quando)::int||' dias' s,
      jsonb_build_array(jsonb_build_array('Pré-venda','PV-'||o.pv), jsonb_build_array('Separada em', to_char(quando at time zone 'America/Sao_Paulo','DD/MM "às" HH24:MI')), jsonb_build_array('Na AdSomos','Conferida, sem nota')) d,
      'Confirmar a entrega e faturar a PV-'||o.pv f, quando
      from o cross join lateral (select (array_agg(z->>'code' order by (z->>'qty')::numeric desc))[1] sku, sum((z->>'qty')::numeric) pcs from jsonb_array_elements(o.data->'items') z) it
     where quando < now() - interval '3 days' and quando > now() - interval '60 days')
  , enc as (select distinct z->>'code' sku from public.orders x, jsonb_array_elements(case when jsonb_typeof(x.data->'items')='array' then x.data->'items' else '[]'::jsonb end) z
     where x.data->>'status' not in ('enviado','excluido','cancelado') and coalesce(nullif(z->>'qtyEnc',''),'0')::numeric > 0)
  , rs as (
    select 'res-'||p.sku||'-'||p.reservado::float8 id, 2 n, p.sku, 'Vendido mais do que tem' t, p.reservado::float8||' reservadas, '||p.fisico::float8||' no estoque' s,
      jsonb_build_array(jsonb_build_array('Reservado', (p.reservado::float8)::text), jsonb_build_array('Físico', (p.fisico::float8)::text)) d, 'Ver as pré-vendas abertas deste produto' f
      from gd_p p where p.fisico > 0 and p.reservado > p.fisico and p.sku not in (select sku from enc))
  , ns as (select s.sku, s.nome, s.fisico from private.gd_saldos s where s.fisico < 0 and s.sku not in (select sku from gd_p) and coalesce(s.nome,'') !~* '^(pintura|frete|servi)')
  , g as (
    select 'negsem-'||count(*) id, 2 n, '' sku, 'Negativos sem endereço' t, count(*)||' produtos com saldo negativo fora do Picking' s,
      (select jsonb_agg(jsonb_build_array(q.sku||' '||coalesce(q.nome,''), (q.fisico::float8)::text) order by q.fisico) from (select * from ns order by fisico limit 15) q) d, 'Corrigir o lançamento ou cadastrar o endereço' f from ns having count(*) > 0
    union all
    select 'aj-'||to_char(hoje,'IYYY-IW'), 2, '', 'Muitos ajustes manuais', count(*)||' em 7 dias', jsonb_build_array(jsonb_build_array('Produtos', count(distinct sku)::text), jsonb_build_array('Peças somadas', coalesce(sum(qtd) filter (where qtd>0),0)::float8::text), jsonb_build_array('Peças tiradas', coalesce(sum(qtd) filter (where qtd<0),0)::float8::text)), 'Exigir motivo no ajuste'
      from private.gd_movs where op = '000002' and hora > hoje - 7 having count(*) >= 20
    union all
    select 'ean-'||count(*), 1, '', 'Endereços sem EAN no produto', count(*)||' produtos não podem ser bipados', jsonb_build_array(jsonb_build_array('Com endereço', (select count(*) from gd_p)::text)), 'Cadastrar os EANs' from gd_p where ean = '' having count(*) > 0)
  , todos as (select id,n,sku,t,s,d,f from i union all select id,n,sku,t,s,d,f from nf union all select id,n,sku,t,s,d,f from rs union all select id,n,sku,t,s,d,f from g)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'n',n,'sku',sku,'t',t,'s',s,'d',d,'f',f) order by n desc, t, id), '[]') into v_ind from todos;
  -- achados da análise manual de 28/12 que a leitura automática não repete
  if hoje < date '2027-01-31' then
    v_ind := v_ind || coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(ant->'ind','[]')) x where x->>'id' in ('i2','i4','i8')), '[]');
  end if;

  -- causa das divergências abertas: análises guardadas + o que as movimentações explicam
  with dv as (select distinct on (d.sku) d.sku, d.em, (d.em at time zone 'America/Sao_Paulo') hl, d.contado - d.fisico dif from public.contagem_divergencias d where d.status = 'ajuste' and d.contado <> d.fisico order by d.sku, d.em desc)
  , dep as (select v.sku, v.em, v.dif, sum(case when m.entra then m.qtd else -m.qtd end) soma, jsonb_agg((case when m.op='000002' then 'Ajuste de ' when m.entra then 'Entrada de ' else 'Saída de ' end)||abs(m.qtd)::float8||' em '||to_char(m.hora,'DD/MM "às" HH24:MI') order by m.hora) ev
      from dv v join private.gd_movs m on m.sku = v.sku and m.hora > v.hl and m.hora < v.hl + interval '10 days' group by 1,2,3)
  , aj as (select distinct on (v.sku) v.sku, v.em, m.qtd, m.hora from dv v join private.gd_movs m on m.sku = v.sku and m.op = '000002' and m.qtd = -v.dif and m.hora < v.hl order by v.sku, m.hora desc)
  , novo as (
    select sku, jsonb_build_object('cf','alta','ca','A diferença saiu do saldo depois da contagem','ac','Atualizar o saldo e dar baixa','ev',ev,'em',now()) j from dep where soma = dif
    union all
    select sku, jsonb_build_object('cf',case when abs(qtd)>=3 then 'alta' else 'media' end,'ca','Ajuste de '||to_char(hora,'DD/MM')||' mudou as mesmas '||abs(qtd)::float8||' peças','ac','Conferir se o ajuste foi errado','ev',jsonb_build_array('Ajuste de '||qtd::float8||' em '||to_char(hora,'DD/MM "às" HH24:MI')),'em',now()) from aj where sku not in (select sku from dep where soma = dif))
  select coalesce(jsonb_object_agg(sku, j), '{}') into v_div from novo;
  -- a análise guardada vale para a contagem que ela analisou; contagem mais nova usa a automática
  v_div := v_div || coalesce((select jsonb_object_agg(k, v) from jsonb_each(coalesce(ant->'div','{}')) e(k,v)
     where not exists (select 1 from public.contagem_divergencias d where d.sku = e.k and d.em > (e.v->>'em')::timestamptz) and coalesce(e.v->>'manual','') = '1'), '{}');

  r := jsonb_build_object('lido_em', now(), 'movs', (select count(*) from private.gd_movs), 'desde', (select min(data) from private.gd_movs),
    'saldo', (select coalesce(jsonb_object_agg(sku, coalesce(fisico,0)::float8), '{}') from gd_p),
    'parado', (select coalesce(jsonb_object_agg(sku, ult), '{}') from gd_p where fisico > 0 and ult < hoje - 28),
    'giro', (select coalesce(jsonb_object_agg(sku, jsonb_build_array(n, q)), '{}') from (select sku, count(distinct serie||'-'||nota) n, sum(qtd)::float8 q from private.gd_movs where not entra and op in ('1P','1PE','32P') and hora >= hoje - 30 and sku in (select sku from gd_p) group by sku having count(distinct serie||'-'||nota) >= 2) z),
    'devol', (select coalesce(jsonb_object_agg(sku, j), '{}') from (select distinct on (sku) sku, jsonb_build_array(hora::date, case when op='10P' then 'T' else 'D' end, nota, qtd::float8) j from private.gd_movs where entra and op in ('3P','10P') and hora >= hoje - 30 and sku in (select sku from gd_p) order by sku, hora desc) z),
    'canc', (select coalesce(jsonb_object_agg(sku, j), '{}') from (select distinct on (c.sku) c.sku, jsonb_build_array(c.em, c.ref, c.qtd::float8) j from (
        select sku, em, 'PV-'||pv ref, qtd from private.gd_cancel
        union all -- site e marketplaces: o Picking guarda o cancelamento da Magazord ("Situação mudou" não é cancelamento)
        select z->>'code', (to_timestamp((x.data->>'deletedAt')::numeric/1000) at time zone 'America/Sao_Paulo')::date, x.id, sum((z->>'qty')::numeric)
          from public.orders x cross join lateral jsonb_array_elements(x.data->'items') z
         where x.data->>'status' = 'excluido' and x.data->>'deleteReason' ~* 'cancelad' and x.data->>'deletedAt' ~ '^\d+$' and jsonb_typeof(x.data->'items') = 'array' group by 1,2,3) c
       where c.em >= hoje - 30 and c.sku in (select sku from gd_p) order by c.sku, c.em desc) z),
    'ind', v_ind, 'div', v_div);
  insert into public.guardiao (id, dados, por) values ('radar', r, null) on conflict (id) do update set dados = excluded.dados, por = null;
  drop table gd_p;
end $f$;
revoke all on function private.guardiao_recalcula() from public, anon, authenticated;

-- Entrada única do Monitor AdSomos (mesma chave da leitura de estoque)
create or replace function public.guardiao_receber(p_key text, p_tipo text, p_itens jsonb default '[]', p_desde date default null, p_leitura timestamptz default null)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare n integer := 0; x integer := 0; antes integer;
begin
  perform private.check_sync_key(p_key);
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) > 12000 then raise exception 'lista invalida' using errcode = '22023'; end if;
  if p_tipo = 'saldos' then
    -- vem só quem tem saldo, reserva ou negativo; quem não veio está zerado
    select count(*) into antes from private.gd_saldos where fisico <> 0 or reservado <> 0;
    if jsonb_array_length(p_itens) < antes * 0.6 then raise exception 'saldo incompleto' using errcode = '22023'; end if;
    insert into private.gd_saldos as s (sku, nome, fisico, reservado, ult, em)
      select distinct on (trim(i.p)) trim(i.p), left(i.n,160), coalesce(i.f,0), coalesce(i.r,0), i.u, now() from jsonb_to_recordset(p_itens) as i(p text, n text, f numeric, r numeric, u date) where trim(coalesce(i.p,'')) <> ''
      on conflict (sku) do update set nome = excluded.nome, fisico = excluded.fisico, reservado = excluded.reservado, ult = excluded.ult, em = excluded.em;
    get diagnostics n = row_count;
    update private.gd_saldos set fisico = 0, reservado = 0, em = now() where em < now() and (fisico <> 0 or reservado <> 0); get diagnostics x = row_count;
  elsif p_tipo = 'movs' then
    insert into private.gd_movs as m (chave, sku, data, hora, entra, qtd, antes, op, serie, nota, lido_em)
      select distinct on (i.c) i.c, trim(i.p), i.d, i.h, i.t = 1, coalesce(i.q,0), i.a, i.o, i.s, i.n, coalesce(p_leitura, now()) from jsonb_to_recordset(p_itens) as i(c text, p text, d date, h timestamp, t int, q numeric, a numeric, o text, s text, n text) where i.c is not null and i.d is not null and i.h is not null and i.p is not null
      on conflict (chave) do update set sku = excluded.sku, data = excluded.data, hora = excluded.hora, entra = excluded.entra, qtd = excluded.qtd, antes = excluded.antes, op = excluded.op, serie = excluded.serie, nota = excluded.nota, lido_em = excluded.lido_em;
    get diagnostics n = row_count;
  elsif p_tipo = 'movs_fim' then
    -- leitura completa do período: o que não voltou foi cancelado na AdSomos
    if p_desde is null or p_leitura is null then raise exception 'periodo invalido' using errcode = '22023'; end if;
    delete from private.gd_movs where data >= p_desde and lido_em < p_leitura; get diagnostics x = row_count;
    delete from private.gd_movs where data < current_date - 120;
  elsif p_tipo = 'cancel' then
    insert into private.gd_cancel as c (pv, sku, em, qtd) select i.v, trim(i.p), i.e, sum(coalesce(i.q,0)) from jsonb_to_recordset(p_itens) as i(v bigint, p text, e date, q numeric) where i.v > 0 and i.e is not null and trim(coalesce(i.p,'')) <> '' group by 1,2,3
      on conflict (pv, sku) do update set qtd = excluded.qtd;
    get diagnostics n = row_count; delete from private.gd_cancel where em < current_date - 60;
  elsif p_tipo = 'abertas' then
    delete from private.gd_abertas where pv > 0; insert into private.gd_abertas select distinct i.v from jsonb_to_recordset(p_itens) as i(v bigint) where i.v > 0; get diagnostics n = row_count;
  elsif p_tipo = 'recalcular' then perform private.guardiao_recalcula();
  else raise exception 'tipo invalido' using errcode = '22023'; end if;
  insert into private.monitor_leituras (nome, em, n) values ('guardiao_'||p_tipo, now(), n) on conflict (nome) do update set em = excluded.em, n = excluded.n;
  return jsonb_build_object('gravados', n, 'saiu', x);
end $f$;
revoke all on function public.guardiao_receber(text,text,jsonb,date,timestamptz) from public;
grant execute on function public.guardiao_receber(text,text,jsonb,date,timestamptz) to anon, authenticated, service_role;

-- as análises de 28/12 valem só para as contagens daquele dia
update public.guardiao set dados = jsonb_set(dados, '{div}', (select jsonb_object_agg(k, v || '{"em":"2026-12-28T14:00:00Z","manual":"1"}') from jsonb_each(dados->'div') e(k,v))) where id = 'radar' and not (dados->'div') @? '$.*.manual';
