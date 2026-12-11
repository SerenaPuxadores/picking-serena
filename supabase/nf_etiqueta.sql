-- Situação da etiqueta de transporte de um pedido do e-commerce, como o programa Faturamento Serena registra em fat_pedidos:
-- etiqueta = 'liberada' | 'a_liberar' (o Mercado Livre ainda não liberou) e etiqueta_det (envio do ML: st, sub, limite...).
-- Só leitura. Usada pela Conferência e-commerce ao reimprimir a etiqueta de um pedido já conferido.
create or replace function public.ps_nf_etiqueta(p_mz_id text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r public.fat_pedidos;
begin
  if not (public.app_roles() && array['admin','supervisor','separador','conferente']) then raise exception 'sem permissão'; end if;
  select * into r from public.fat_pedidos where mz_id = p_mz_id and nf_chave is not null order by atualizado_em desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('mz_id', r.mz_id, 'nf_numero', r.nf_numero, 'etiqueta', r.etiqueta, 'etiqueta_det', r.etiqueta_det,
    'etiqueta_em', r.etiqueta_em, 'etiqueta_pedida_em', r.etiqueta_pedida_em, 'etiqueta_impressa_em', r.etiqueta_impressa_em);
end $$;
revoke all on function public.ps_nf_etiqueta(text) from public, anon;
grant execute on function public.ps_nf_etiqueta(text) to authenticated;
