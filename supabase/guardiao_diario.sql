-- Guardião do Estoque · lista automática, avisos no WhatsApp e Painel TV (dez/2026)
alter table public.guardiao drop constraint if exists guardiao_id_check;
alter table public.guardiao add constraint guardiao_id_check check (id in ('radar','config','fila','indicios','proxima'));

-- foto de quem conta (imagem pequena em texto, só para quem tem acesso ao Picking)
create table if not exists public.pessoa_fotos (id uuid primary key references public.profiles(id) on delete cascade, foto text not null check (foto ~ '^data:image/(jpeg|webp|png);base64,' and length(foto) < 120000), updated_at timestamptz not null default now());
alter table public.pessoa_fotos enable row level security;
drop policy if exists pessoa_fotos_sel on public.pessoa_fotos;
create policy pessoa_fotos_sel on public.pessoa_fotos for select using ((select public.app_role()) is not null);
drop policy if exists pessoa_fotos_mod on public.pessoa_fotos;
create policy pessoa_fotos_mod on public.pessoa_fotos for all using ((select public.app_roles()) && array['admin','supervisor']) with check ((select public.app_roles()) && array['admin','supervisor']);

-- o que já foi avisado (não repete) e o que falhou; escrita só pela função guardiao
create table if not exists public.guardiao_avisos (chave text primary key, status text not null, destino text, erro text, tentativas int not null default 1, em timestamptz not null default now());
alter table public.guardiao_avisos enable row level security;
drop policy if exists guardiao_avisos_sel on public.guardiao_avisos;
create policy guardiao_avisos_sel on public.guardiao_avisos for select using ((select public.app_roles()) && array['admin','supervisor']);

-- Painel TV: quem conta hoje, sem produtos nem motivos
create or replace function public.guardiao_tv() returns jsonb language sql stable security definer set search_path to '' as $f$
  with h as (select now() at time zone 'America/Sao_Paulo' t), c as (select coalesce((select dados from public.guardiao where id='config'),'{}') d)
  select coalesce(jsonb_agg(jsonb_build_object('id',o.para,'nome',split_part(trim(coalesce(p.name,'')),' ',1),'foto',f.foto,'fim',o.status='fin' and n.feito>=cardinality(o.skus),'feito',n.feito,'total',cardinality(o.skus)) order by p.name),'[]')
    from public.contagens o join public.profiles p on p.id=o.para left join public.pessoa_fotos f on f.id=o.para
    cross join lateral (select count(distinct i.sku) feito from public.contagem_itens i where i.contagem_id=o.id and i.sku = any(o.skus)) n
   where o.origem='guardiao' and o.dia=(select t::date from h) and (select extract(hour from t) from h) < coalesce((select (d->>'h2')::int from c),17) and (select public.app_role()) is not null
$f$;
revoke all on function public.guardiao_tv() from public, anon; grant execute on function public.guardiao_tv() to authenticated, service_role;

-- a cada 5 min, das 7h às 18h55 de Brasília, em dias úteis; a função decide o que fazer em cada hora
select cron.schedule('guardiao-diario', '*/5 10-21 * * 1-5', $c$
  select net.http_post(url := 'https://dtrfujxhfcyefbipkcwz.supabase.co/functions/v1/guardiao',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',(select value from public.app_secrets where name='push_webhook')),
    body := '{"action":"tick"}'::jsonb, timeout_milliseconds := 60000);
$c$);
