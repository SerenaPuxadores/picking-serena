-- Link sem login do Painel da expedição (TV): #tv=<chave>. Só o administrador gera ou troca a chave.
-- A função tv-login confere a chave e entra com a conta "Painel TV · Expedição" (nível painel).
create or replace function public.tv_key(p_rotate boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not is_ps_admin() then raise exception 'Só o administrador gera o link do painel.'; end if;
  select value into k from app_secrets where name='tv_key';
  if k is null or p_rotate then
    k := translate(encode(extensions.gen_random_bytes(18),'base64'), '+/=', '-_');
    insert into app_secrets(name, value) values ('tv_key', k) on conflict (name) do update set value = excluded.value;
  end if;
  return k;
end $$;
revoke all on function public.tv_key(boolean) from public, anon;
grant execute on function public.tv_key(boolean) to authenticated;
