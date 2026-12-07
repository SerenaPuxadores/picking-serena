// Picking Serena · Painel da expedição (TV) sem digitar usuário e senha
//  POST {key} -> confere a chave do link (app_secrets.tv_key) e devolve um token de login de uso único
//  da conta "Painel TV · Expedição" (nível painel: só exibe a fila). O app troca o token por uma sessão
//  normal do Supabase, que fica salva na TV Box e se renova sozinha. Publicar com verify_jwt = false.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";

const URL_ = Deno.env.get("SUPABASE_URL")!;
let KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!KEY) { try { KEY = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; } catch { /* */ } }
const sb = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const TV_EMAIL = "painel.tv@usuarios.picking-serena.invalid"; // domínio reservado: nunca recebe e-mail
const TV_NAME = "Painel TV · Expedição";
const igual = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function contaTv(): Promise<string> {
  const { data: p } = await sb.from("profiles").select("id,role,active").eq("email", TV_EMAIL).maybeSingle();
  let id = p?.id as string | undefined;
  if (!id) {
    const senha = crypto.randomUUID() + crypto.randomUUID(); // ninguém usa: o acesso é só pelo link
    const { data, error } = await sb.auth.admin.createUser({ email: TV_EMAIL, password: senha, email_confirm: true, user_metadata: { name: TV_NAME } });
    if (error) throw new Error(error.message);
    id = data.user!.id;
  }
  // sempre nível "painel" (só exibe a fila) e ativa
  if (!p || p.role !== "painel" || p.active === false) {
    const { error } = await sb.from("profiles").upsert({ id, email: TV_EMAIL, name: TV_NAME, role: "painel", roles: ["painel"], active: true }, { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  return id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const { data: s } = await sb.from("app_secrets").select("value").eq("name", "tv_key").maybeSingle();
    const k = String(b?.key || "");
    if (!s?.value || !k || !igual(k, String(s.value))) return json({ error: "Link do painel inválido. Peça um novo link ao administrador." }, 401);
    await contaTv();
    const { data, error } = await sb.auth.admin.generateLink({ type: "magiclink", email: TV_EMAIL });
    if (error || !data?.properties?.hashed_token) return json({ error: error?.message || "Não consegui gerar o acesso." }, 500);
    return json({ token_hash: data.properties.hashed_token, email: TV_EMAIL });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
