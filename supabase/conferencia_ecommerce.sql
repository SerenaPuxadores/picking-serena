-- Conferência e-commerce (DANFE simplificada → pedido; conferência concluída → etiqueta de transporte)
-- A tabela fat_pedidos é do programa Faturamento Serena (robô do Gerentec, função fat-api). Já aplicado no projeto.
alter table public.fat_pedidos
  add column if not exists conferido_em timestamptz,
  add column if not exists conferido_por uuid,
  add column if not exists etiqueta_pedida_em timestamptz;

-- acha o pedido pela chave da NF (código de barras da DANFE simplificada)
create or replace function public.ps_nf_pedido(p_chave text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k text := regexp_replace(coalesce(p_chave,''), '\D', '', 'g'); r public.fat_pedidos;
begin
  if not (public.app_roles() && array['admin','supervisor','separador','conferente']) then raise exception 'sem permissão'; end if;
  if length(k) <> 44 then return null; end if;
  select * into r from public.fat_pedidos where nf_chave = k order by atualizado_em desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('mz_id', r.mz_id, 'codigo', r.codigo, 'origem', r.origem, 'cliente', r.cliente, 'transportadora', r.transportadora,
    'nf_numero', r.nf_numero, 'nf_chave', r.nf_chave, 'nf_em', r.nf_em, 'conferido_em', r.conferido_em,
    'etiqueta_pedida_em', r.etiqueta_pedida_em, 'etiqueta_impressa_em', r.etiqueta_impressa_em);
end $$;

-- NF e situação da etiqueta de vários pedidos (id da Magazord)
create or replace function public.ps_nf_info(p_mz_ids text[])
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.app_roles() && array['admin','supervisor','separador','conferente']) then raise exception 'sem permissão'; end if;
  return query select jsonb_build_object('mz_id', f.mz_id, 'codigo', f.codigo, 'nf_numero', f.nf_numero, 'nf_chave', f.nf_chave, 'transportadora', f.transportadora,
      'conferido_em', f.conferido_em, 'etiqueta_pedida_em', f.etiqueta_pedida_em, 'etiqueta_impressa_em', f.etiqueta_impressa_em)
    from public.fat_pedidos f where f.mz_id = any(p_mz_ids);
end $$;

-- conferência concluída → pede a etiqueta (o Faturamento Serena imprime); p_reimprimir pede de novo
create or replace function public.ps_pedir_etiqueta(p_mz_id text, p_reimprimir boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.fat_pedidos;
begin
  if not (public.app_roles() && array['admin','supervisor','conferente']) then raise exception 'sem permissão'; end if;
  update public.fat_pedidos set
      conferido_em = case when p_reimprimir and conferido_em is not null then conferido_em else now() end,
      conferido_por = coalesce(case when p_reimprimir then conferido_por end, auth.uid()),
      etiqueta_pedida_em = now()
    where mz_id = p_mz_id and nf_chave is not null
    returning * into r;
  if not found then raise exception 'Pedido sem NF registrada: fature antes de conferir.'; end if;
  return jsonb_build_object('mz_id', r.mz_id, 'nf_numero', r.nf_numero, 'etiqueta_pedida_em', r.etiqueta_pedida_em, 'etiqueta_impressa_em', r.etiqueta_impressa_em);
end $$;

revoke all on function public.ps_nf_pedido(text), public.ps_nf_info(text[]), public.ps_pedir_etiqueta(text, boolean) from public, anon;
grant execute on function public.ps_nf_pedido(text), public.ps_nf_info(text[]), public.ps_pedir_etiqueta(text, boolean) to authenticated;
