-- Picking Serena · relatório diário das encomendas decididas por Compras, pelo WhatsApp (função wa-relatorio)
-- Pode rodar de novo sem problema. O número do contato fica só no banco (este repositório é público).
create table if not exists public.wa_relatorio_cfg (
  id int primary key default 1 check (id = 1),
  ativo boolean not null default true,             -- envio automático ligado
  modo text not null default 'teste' check (modo in ('teste','contato')), -- teste = só para o próprio número conectado
  destino_numero text,                              -- só dígitos, com DDI
  destino_nome text,
  updated_at timestamptz not null default now()
);
insert into public.wa_relatorio_cfg (id) values (1) on conflict do nothing;

create table if not exists public.wa_relatorio_envios (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('auto','manual')),
  de timestamptz not null,
  ate timestamptz not null,
  status text not null default 'enviando' check (status in ('enviando','enviado','vazio','erro')),
  destino text,
  teste boolean not null default true,
  pvs int, itens int, pecas int,
  marcas_ok text[] not null default '{}',           -- marcas cuja mensagem já saiu: a nova tentativa não repete
  tentativas int not null default 1,
  erro text,
  por uuid,
  por_nome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists wa_relatorio_auto_uidx on public.wa_relatorio_envios(ate) where tipo = 'auto';

alter table public.wa_relatorio_cfg enable row level security;
alter table public.wa_relatorio_envios enable row level security;
drop policy if exists wa_rel_cfg_sel on public.wa_relatorio_cfg;
create policy wa_rel_cfg_sel on public.wa_relatorio_cfg for select to authenticated using (public.wa_pode_ver());
drop policy if exists wa_rel_env_sel on public.wa_relatorio_envios;
create policy wa_rel_env_sel on public.wa_relatorio_envios for select to authenticated using (public.wa_pode_ver());
revoke all on public.wa_relatorio_cfg, public.wa_relatorio_envios from anon;

-- 16:30 de Brasília (19:30 UTC), de segunda a sexta; as rodadas seguintes só agem se a anterior falhou
select cron.schedule('wa-relatorio-1630', '30-55/5 19 * * 1-5', $c$
  select net.http_post(
    url := 'https://dtrfujxhfcyefbipkcwz.supabase.co/functions/v1/wa-relatorio',
    headers := jsonb_build_object('Content-Type','application/json',
                 'x-push-secret', (select value from public.app_secrets where name = 'push_webhook')),
    body := '{"action":"auto"}'::jsonb,
    timeout_milliseconds := 60000);
$c$);
