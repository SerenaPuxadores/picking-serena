-- Rodar no projeto Supabase do PAINEL DE ENVIOS (ubbsnvbpgxmmsfvzcixa), não no do Picking.
-- Fotos dos produtos para a Conferência e-commerce do Picking: mesma tabela do "Vendas ao vivo" (mkt_product_images).
-- Só leitura: código base -> URL do CDN da Magazord. Até 200 códigos por chamada.
create or replace function public.pe_imagens_produtos(p_codigos text[])
returns table(codigo text, url text) language sql stable security definer set search_path = public as $$
  select i.codigo, i.url from public.mkt_product_images i
  where i.url is not null
    and i.codigo = any((select array_agg(distinct split_part(trim(c), '-', 1)) from unnest(p_codigos[1:200]) c))
$$;
revoke all on function public.pe_imagens_produtos(text[]) from public;
grant execute on function public.pe_imagens_produtos(text[]) to anon, authenticated;
