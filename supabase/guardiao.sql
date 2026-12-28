-- Guardião do Estoque · ordem de contagem do dia (dez/2026)
-- Só acrescenta colunas em contagens; as contagens que já existem continuam iguais (origem 'manual').
-- origem: quem criou a contagem · skus: lista fechada de produtos · para: quem vai contar
-- dia: dia da ordem · motivos: por que cada produto entrou, ex.: {"13776":["Saldo de -5"]}. A tela de quem conta não mostra (contagem às cegas).
alter table public.contagens
  add column if not exists origem text not null default 'manual' check (origem in ('manual','guardiao')),
  add column if not exists skus text[] not null default '{}',
  add column if not exists para uuid,
  add column if not exists dia date,
  add column if not exists motivos jsonb;
-- uma ordem por pessoa por dia
create unique index if not exists contagens_guardiao_dia on public.contagens (dia, para) where origem = 'guardiao';
