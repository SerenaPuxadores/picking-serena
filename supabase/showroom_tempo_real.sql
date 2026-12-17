-- Painel do showroom em tempo real (dez/2026). Aplicar ANTES de publicar o app.
-- Manda um aviso SEM DADOS ("mudou") quando um pedido de cliente na loja, ou a configuração do painel, muda.
-- O painel recebe o aviso e só então busca a lista pela showroom_feed, que continua exigindo a chave do link.
create or replace function public.showroom_avisa() returns trigger
language plpgsql security definer set search_path to '' as $$
declare avisa boolean := false;
begin
  if tg_table_name = 'config' then
    avisa := new.id = 'showroom';
  else
    if tg_op <> 'DELETE' then avisa := coalesce(new.data->>'naLoja','') = 'true'; end if;
    if tg_op <> 'INSERT' and not avisa then avisa := coalesce(old.data->>'naLoja','') = 'true'; end if;
  end if;
  if avisa and tg_op = 'UPDATE' then avisa := new.data is distinct from old.data; end if;
  if avisa then
    begin perform realtime.send('{}'::jsonb, 'mudou', 'showroom-avisos', false);
    exception when others then raise warning 'aviso do showroom não enviado: %', sqlerrm; end; -- nunca atrapalha a gravação do pedido
  end if;
  return null;
end $$;
revoke all on function public.showroom_avisa() from public, anon, authenticated;
drop trigger if exists showroom_avisa on public.orders;
create trigger showroom_avisa after insert or update or delete on public.orders for each row execute function public.showroom_avisa();
drop trigger if exists showroom_avisa on public.config;
create trigger showroom_avisa after insert or update on public.config for each row execute function public.showroom_avisa();
