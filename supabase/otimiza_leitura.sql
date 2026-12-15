-- Otimização de leitura (dez/2026). Aplicar ANTES de publicar o app que busca só o que mudou.
-- 1) updated_at sempre com a hora do servidor: é por ela que o app sabe o que mudou.
create or replace function public.marca_updated_at() returns trigger language plpgsql set search_path to '' as $$
begin new.updated_at := now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['orders','products','blocks','config','purchases','invoices'] loop
    execute format('drop trigger if exists zz_updated_at on public.%I', t);
    execute format('create trigger zz_updated_at before insert or update on public.%I for each row execute function public.marca_updated_at()', t);
  end loop; end $$;
create index if not exists orders_updated_at_idx on public.orders (updated_at);
create index if not exists products_updated_at_idx on public.products (updated_at);

-- 2) Permissão conferida uma vez por consulta, e não em cada linha. Quem pode ver ou alterar continua igual.
alter policy orders_select    on public.orders    using ((select app_role()) is not null);
alter policy products_select  on public.products  using ((select app_role()) is not null);
alter policy blocks_select    on public.blocks    using ((select app_role()) is not null);
alter policy config_select    on public.config    using ((select app_role()) is not null);
alter policy invoices_select  on public.invoices  using ((select app_role()) is not null);
alter policy purchases_select on public.purchases using ((select app_role()) is not null);
-- as regras de escrita (ALL) também entram na leitura
alter policy products_write  on public.products  using ((select app_roles()) && array['admin','supervisor','estoque','comercial','compras']) with check ((select app_roles()) && array['admin','supervisor','estoque','comercial','compras']);
alter policy invoices_write  on public.invoices  using ((select app_roles()) && array['admin','supervisor','compras','estoque']) with check ((select app_roles()) && array['admin','supervisor','compras','estoque']);
alter policy blocks_write    on public.blocks    using ((select app_roles()) && array['admin','supervisor','estoque']) with check ((select app_roles()) && array['admin','supervisor','estoque']);
alter policy purchases_write on public.purchases using ((select app_roles()) && array['admin','supervisor','compras']) with check ((select app_roles()) && array['admin','supervisor','compras']);
