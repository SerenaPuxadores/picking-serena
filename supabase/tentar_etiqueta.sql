-- Fim da Conferência e-commerce: tenta a etiqueta de transporte na hora, antes de o Picking dizer que ela não está liberada.
-- Só dispara a função fat-api (ação tentar_etiqueta) com a chave guardada no servidor; a resposta fica em
-- fat_pedidos.etiqueta / etiqueta_det.tent (com o id devolvido aqui) e o Picking lê por ps_nf_etiqueta.
create or replace function public.ps_tentar_etiqueta(p_mz_id text, p_so_consulta boolean default false)
returns text language plpgsql security definer set search_path to 'public' as $$
declare v_id text := gen_random_uuid()::text;
begin
  if not (public.app_roles() && array['admin','supervisor','conferente']) then raise exception 'sem permissão'; end if;
  if not exists (select 1 from public.fat_pedidos where mz_id = p_mz_id and nf_chave is not null) then raise exception 'Pedido sem NF registrada.'; end if;
  perform net.http_post(
    url := 'https://dtrfujxhfcyefbipkcwz.supabase.co/functions/v1/fat-api',
    body := jsonb_build_object('action','tentar_etiqueta','mz_id',p_mz_id,'id',v_id,'so_consulta',p_so_consulta),
    headers := jsonb_build_object('Content-Type','application/json','x-fat-key',(select value from public.app_secrets where name = 'fat_robo_key')),
    timeout_milliseconds := 60000);
  return v_id;
end $$;
revoke all on function public.ps_tentar_etiqueta(text, boolean) from public, anon;
grant execute on function public.ps_tentar_etiqueta(text, boolean) to authenticated;
