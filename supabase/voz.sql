-- Busca de puxador por voz (painel da TV Box do showroom, /voz#k=<chave do showroom>), dez/2026.
-- Só acrescenta 2 funções. Usa a mesma fila de consultas de saldo da extensão do AdSomos (estoque_consultas)
-- e a mesma chave do link do painel do showroom (app_secrets.showroom_key). Não altera nada existente.

-- PAINEL: pede o saldo físico de um produto (a extensão responde em alguns segundos)
create or replace function public.voz_estoque(p_key text, p_produto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare k text; v_id uuid; v_st record;
begin
  select value into k from app_secrets where name = 'showroom_key';
  if k is null or p_key is null or p_key <> k then raise exception 'LINK_INVALIDO' using errcode = '42501'; end if;
  if coalesce(trim(p_produto),'') = '' or length(p_produto) > 40 then raise exception 'produto invalido'; end if;
  select visto_em, adsomos_aberto into v_st from private.extensao_status where id = 1;
  if v_st.visto_em is null or v_st.visto_em < now() - interval '20 seconds' then raise exception 'EXTENSAO_OFFLINE'; end if;
  if not v_st.adsomos_aberto then raise exception 'ADSOMOS_FECHADO'; end if;
  -- no máximo 30 pedidos por minuto pelo painel (proteção contra abuso do link)
  if (select count(*) from estoque_consultas where pedido_por is null and pedido_em > now() - interval '1 minute') >= 30 then
    raise exception 'MUITAS_CONSULTAS';
  end if;
  insert into estoque_consultas(produto_id, tipo, pedido_por) values (trim(p_produto), 'saldo', null) returning id into v_id;
  return v_id;
end $$;

-- PAINEL: lê o resultado do pedido (status, físico, reservado e, quando a extensão mandar, preço em dados.preco)
create or replace function public.voz_estoque_ler(p_key text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  select value into k from app_secrets where name = 'showroom_key';
  if k is null or p_key is null or p_key <> k then raise exception 'LINK_INVALIDO' using errcode = '42501'; end if;
  select jsonb_build_object('status', status, 'fisico', fisico, 'reservado', reservado, 'erro', erro, 'dados', dados)
    into v from estoque_consultas where id = p_id;
  return coalesce(v, jsonb_build_object('status', 'erro', 'erro', 'não encontrado'));
end $$;

revoke all on function public.voz_estoque(text, text) from public;
revoke all on function public.voz_estoque_ler(text, uuid) from public;
grant execute on function public.voz_estoque(text, text) to anon, authenticated;
grant execute on function public.voz_estoque_ler(text, uuid) to anon, authenticated;
