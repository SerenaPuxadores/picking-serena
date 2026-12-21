-- Contagem de estoque (inventário) · dez/2026
-- 3 tabelas novas. Não altera nenhuma tabela existente.
-- contagens            : cabeçalho (filtros, quem criou, endereço aberto agora)
-- contagem_itens       : cada item concluído (endereço + produto); sku '' = endereço vazio
-- contagem_divergencias: itens que não bateram com o saldo físico do AdSomos
create table if not exists public.contagens (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'end' check (tipo in ('end','prod')),
  arm text not null default 'est',
  ruas text[] not null default '{}',
  lados text[] not null default '{}',
  marcas text[] not null default '{}',
  escopo text not null default 'sem' check (escopo in ('sem','todos')),
  status text not null default 'and' check (status in ('and','fin')),
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  fim_por uuid,
  fim_em timestamptz,
  agora text,              -- endereço aberto agora (bloqueia para os outros)
  agora_por uuid,
  agora_em timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.contagem_itens (
  contagem_id uuid not null references public.contagens(id) on delete cascade,
  endereco text not null default '',
  sku text not null default '',
  qtd numeric not null default 0,
  modo text,
  por uuid default auth.uid(),
  em timestamptz not null default now(),
  fisico numeric,
  reservado numeric,
  separado numeric,
  faturado numeric,
  resultado text,
  updated_at timestamptz not null default now(),
  primary key (contagem_id, endereco, sku)
);
create index if not exists contagem_itens_sku on public.contagem_itens (sku);

create table if not exists public.contagem_divergencias (
  id bigint generated always as identity primary key,
  contagem_id uuid not null references public.contagens(id) on delete cascade,
  sku text not null,
  motivo text not null default 'qtd' check (motivo in ('qtd','fora')),
  fisico numeric,
  reservado numeric,
  separado numeric,
  faturado numeric,
  contado numeric,
  enderecos text[] not null default '{}',
  status text not null default 'ajuste' check (status in ('saldo','aguarda','ajuste','fora','ajustado','resolvido')),
  por uuid default auth.uid(),
  em timestamptz not null default now(),
  resolvido_por uuid,
  resolvido_em timestamptz,
  obs text,
  updated_at timestamptz not null default now()
);
create unique index if not exists contagem_div_aberta on public.contagem_divergencias (contagem_id, sku) where status in ('saldo','aguarda','ajuste','fora');

-- hora do servidor em updated_at (o app busca só o que mudou)
do $$ declare t text; begin
  foreach t in array array['contagens','contagem_itens','contagem_divergencias'] loop
    execute format('drop trigger if exists zz_updated_at on public.%I', t);
    execute format('create trigger zz_updated_at before insert or update on public.%I for each row execute function public.marca_updated_at()', t);
  end loop; end $$;

-- acesso: todos com nível leem; Administrador, Supervisor e Estoque contam; só o Administrador apaga
alter table public.contagens enable row level security;
alter table public.contagem_itens enable row level security;
alter table public.contagem_divergencias enable row level security;
do $$ declare t text; begin
  foreach t in array array['contagens','contagem_itens','contagem_divergencias'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('create policy %I on public.%I for select using ((select public.app_role()) is not null)', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('create policy %I on public.%I for insert with check ((select public.app_roles()) && array[''admin'',''supervisor'',''estoque''])', t||'_insert', t);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('create policy %I on public.%I for update using ((select public.app_roles()) && array[''admin'',''supervisor'',''estoque'']) with check ((select public.app_roles()) && array[''admin'',''supervisor'',''estoque''])', t||'_update', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
  end loop; end $$;
-- recontar um item apaga a linha dele; excluir a contagem inteira é só do Administrador
create policy contagem_itens_delete on public.contagem_itens for delete using ((select public.app_roles()) && array['admin','supervisor','estoque']);
create policy contagens_delete on public.contagens for delete using ((select public.app_roles()) && array['admin']);
create policy contagem_divergencias_delete on public.contagem_divergencias for delete using ((select public.app_roles()) && array['admin']);

-- tempo real
do $$ declare t text; begin
  foreach t in array array['contagens','contagem_itens','contagem_divergencias'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop; end $$;
