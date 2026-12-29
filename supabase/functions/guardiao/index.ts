// Picking Serena · Guardião do Estoque
//  tick   -> cron a cada 5 min em dias úteis: cria a lista (h1), avisa quem conta, lembra 1 h antes, encerra (h2), manda o resumo e os alertas
//  avisar -> a tela enviou uma lista ou trocou a pessoa: manda a mensagem na hora
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { comPadrao, sugere, feriado, diaDe, br2, txLista, txLembrete, txUrgente, txResumo } from "./lista.js";

let KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!KEY) { try { KEY = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; } catch { /* */ } }
const sb = createClient(Deno.env.get("SUPABASE_URL")!, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const ok = async (q: any) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
async function tudo(q: () => any) { const out: any[] = []; for (let f = 0; ; f += 1000) { const d = await ok(q().range(f, f + 999)); out.push(...d); if (d.length < 1000) return out; } }

async function base() {
  const [g, seg, gente] = await Promise.all([ok(sb.from("guardiao").select("id,dados")), ok(sb.from("app_secrets").select("name,value").in("name", ["evolution_url", "evolution_instance", "evolution_apikey", "evolution_dono"])), ok(sb.from("profiles").select("id,name,role,roles,active"))]);
  const G = Object.fromEntries(g.map((r: any) => [r.id, r.dados])), v = Object.fromEntries(seg.map((r: any) => [r.name, r.value]));
  return { G, cfg: comPadrao(G.config), v, nome: Object.fromEntries(gente.map((p: any) => [p.id, p.name])) as Record<string, string>,
    pessoas: gente.filter((p: any) => p.active !== false && [p.role, ...(p.roles || [])].some((r: string) => ["admin", "supervisor", "estoque"].includes(r))).map((p: any) => p.id) as string[] };
}
type B = Awaited<ReturnType<typeof base>>;

// cada aviso tem uma chave: sai uma vez só; se falhar, tenta de novo até 5 vezes
async function avisa(b: B, chave: string, numero: string, texto: string, destino: string) {
  const { data: ja } = await sb.from("guardiao_avisos").select("*").eq("chave", chave).maybeSingle();
  if (ja && (ja.status === "enviado" || (ja.status === "erro" && ja.tentativas >= 5) || (ja.status === "sem_numero" && !numero) || (ja.status === "enviando" && Date.now() - Date.parse(ja.em) < 4 * 60e3))) return ja.status;
  const tentativas = (ja?.tentativas || 0) + 1, grava = (status: string, erro: string | null = null) => ok(sb.from("guardiao_avisos").upsert({ chave, status, destino, erro, tentativas, em: new Date().toISOString() }));
  if (!numero) { await grava("sem_numero"); return "sem_numero"; }
  await grava("enviando");
  try {
    if (!b.v.evolution_apikey) throw new Error("A chave da Evolution ainda não foi guardada");
    const r = await fetch(`${b.v.evolution_url}/message/sendText/${encodeURIComponent(b.v.evolution_instance)}`, { method: "POST", headers: { apikey: b.v.evolution_apikey, "Content-Type": "application/json" }, body: JSON.stringify({ number: numero, text: texto }), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`A Evolution recusou o envio (${r.status})`);
    if (j?.key?.id) await sb.from("wa_msgs").upsert({ id: j.key.id, origem: "bot" }); // o assistente de Compras ignora
    await grava("enviado"); return "enviado";
  } catch (e) { await grava("erro", String((e as Error).message || e).slice(0, 200)); return "erro"; }
}
const zap = (b: B, id: string) => String(b.cfg.tel[id] || "").replace(/\D/g, "");
const dono = (b: B) => String(b.v.evolution_dono || "").replace(/\D/g, "");

async function mandaLista(b: B, c: any) {
  if (!b.cfg.wa.lista || !c.para || c.status !== "and") return "desligado";
  const p = (await ok(sb.from("products").select("id,loc:data->>loc").in("id", (c.skus || []).slice(0, 1))))[0];
  return avisa(b, `lista:${c.id}:${c.para}`, zap(b, c.para), txLista(b.nome[c.para], p?.loc, (c.skus || []).length, b.cfg.h2), b.nome[c.para]);
}
const contagens = (hoje: string) => ok(sb.from("contagens").select("*").eq("origem", "guardiao").or(`status.eq.and,dia.eq.${hoje}`).order("criado_em"));

async function cria(b: B, hoje: string) {
  const { cfg, G } = b, ordens = await contagens(hoje);
  if (ordens.filter((c: any) => c.dia === hoje).length >= cfg.pes) return;
  const { data: ja } = await sb.from("guardiao_avisos").select("*").eq("chave", `auto:${hoje}`).maybeSingle();
  if (ja && (ja.status === "enviado" || ja.tentativas >= 5 || (ja.status === "enviando" && Date.now() - Date.parse(ja.em) < 4 * 60e3))) return; // uma vez por dia: se o gestor cancelar, não volta sozinha
  const marca = (status: string, erro: string | null = null) => ok(sb.from("guardiao_avisos").upsert({ chave: `auto:${hoje}`, status, erro, destino: "lista do dia", tentativas: (ja?.tentativas || 0) + 1, em: new Date().toISOString() }));
  await marca("enviando");
  try {
    const desde = new Date(Date.now() - 90 * 864e5).toISOString();
    const [prod, bl, itens, and] = await Promise.all([tudo(() => sb.from("products").select("id,nome:data->>name,loc:data->>loc").neq("data->>loc", "").neq("id", "MOSTRUARIO-ORION").order("id")), ok(sb.from("blocks").select("data")), tudo(() => sb.from("contagem_itens").select("sku,em,por").gte("em", desde).neq("sku", "").order("em").order("contagem_id").order("endereco").order("sku")), ok(sb.from("contagens").select("agora_por,agora_em").eq("status", "and"))]);
    const r = sugere({ hoje, produtos: prod, blocos: bl.map((x: any) => x.data), itens, radar: G.radar, cfg, fila: G.fila, fech: G.indicios, proxima: G.proxima, ordens, pessoas: b.pessoas, ocupados: new Set(and.filter((c: any) => c.agora_por && Date.now() - Date.parse(c.agora_em || 0) < 15 * 60e3).map((c: any) => c.agora_por)) });
    if (!r.grupos.length) { if (r.falta && !r.vez.length && !ordens.length) await avisa(b, `ninguem:${hoje}`, dono(b), "*Guardião do Estoque*\n\nA lista de hoje não saiu: ninguém está ligado para contar.\n\nLigue em Estoque, Guardião, Ajustes, Quem conta.", "Você"); return await marca("enviado"); }
    const foi: string[] = [];
    for (const g of r.grupos) {
      const skus = g.l.map((x: any) => x.p.sku);
      const { error } = await sb.from("contagens").insert({ nome: `Contagem do dia ${br2(hoje)}`, tipo: "end", arm: "est", escopo: "sem", origem: "guardiao", skus, motivos: Object.fromEntries(g.l.map((x: any) => [x.p.sku, x.ms])), para: g.id, dia: hoje });
      if (error && error.code !== "23505") throw new Error(error.message); foi.push(...skus);
    }
    const fila = Object.fromEntries(Object.entries(G.fila || {}).filter(([s]) => !foi.includes(s)));
    await ok(sb.from("guardiao").upsert([{ id: "fila", dados: fila }, { id: "proxima", dados: {} }]));
    await marca("enviado");
  } catch (e) { await marca("erro", String((e as Error).message || e).slice(0, 200)); }
}

async function tick() {
  const agora = Date.now(), L = new Date(agora - 3 * 36e5), hoje = diaDe(new Date(agora).toISOString()), h = L.getUTCHours() + L.getUTCMinutes() / 60;
  if ([0, 6].includes(L.getUTCDay()) || feriado(hoje)) return { nada: "sem expediente" };
  const b = await base(), { cfg, G } = b, feito: string[] = [];
  if (cfg.auto && h >= cfg.h1 && h < cfg.h2 - 1) await cria(b, hoje);
  let ords = await contagens(hoje); const feitos: Record<string, number> = {}, itens: Record<string, any[]> = {};
  for (const c of ords) { itens[c.id] = await ok(sb.from("contagem_itens").select("sku,em").eq("contagem_id", c.id)); feitos[c.id] = new Set(itens[c.id].map((i) => i.sku).filter((s) => (c.skus || []).includes(s))).size; }
  for (const c of ords) {
    const total = (c.skus || []).length;
    if (c.status === "and" && c.dia === hoje && h >= cfg.h1 && h < cfg.h2) {
      feito.push("lista " + await mandaLista(b, c));
      if (cfg.wa.lemb && h >= cfg.h2 - 1 && feitos[c.id] < total) feito.push("lembrete " + await avisa(b, `lemb:${c.id}`, zap(b, c.para), txLembrete(b.nome[c.para], total - feitos[c.id], cfg.h2), b.nome[c.para]));
    }
    // encerra no fim do horário; quem está com um endereço aberto ganha até 30 min
    if (c.status === "and" && (c.dia < hoje || (h >= cfg.h2 && (h >= cfg.h2 + .5 || !c.agora_em || agora - Date.parse(c.agora_em) > 10 * 60e3)))) {
      await ok(sb.from("contagens").update({ status: "fin", fim_em: new Date().toISOString(), agora: null, agora_por: null, agora_em: null }).eq("id", c.id).eq("status", "and")); c.status = "fin"; feito.push("encerrada");
    }
  }
  const urgentes = (G.radar?.ind || []).filter((i: any) => i.n === 3 && !G.indicios?.[i.id]);
  const dh = ords.filter((c: any) => c.dia === hoje);
  if (cfg.wa.res && h >= cfg.h2 && dh.length && dh.every((c: any) => c.status === "fin")) {
    const dv = await ok(sb.from("contagem_divergencias").select("contagem_id,sku,motivo,fisico,contado").in("contagem_id", dh.map((c: any) => c.id)).in("status", ["saldo", "aguarda", "ajuste", "fora"]));
    const nm = await nomes(dv.map((d: any) => d.sku));
    const l = dh.map((c: any) => ({ nome: b.nome[c.para], feito: feitos[c.id], total: (c.skus || []).length, div: dv.filter((d: any) => d.contagem_id === c.id).map((d: any) => ({ sku: d.sku, nome: nm[d.sku] || "", dif: d.motivo === "fora" || d.fisico == null ? null : +d.contado - +d.fisico })) }));
    feito.push("resumo " + await avisa(b, `res:${hoje}`, dono(b), txResumo(hoje, l, urgentes.length), "Você"));
  }
  if (cfg.wa.urg && h >= 8 && h < 18) {
    const { data: ja } = await sb.from("guardiao_avisos").select("chave").like("chave", "ind:%"); const vistos = new Set((ja || []).map((x) => x.chave));
    const novos = urgentes.filter((i: any) => !vistos.has("ind:" + i.id));
    if (novos.length) {
      const nm = await nomes(novos.map((i: any) => i.sku).filter(Boolean)), r = await avisa(b, `urg:${hoje}:${novos[0].id}`, dono(b), txUrgente(novos.map((i: any) => ({ ...i, nome: nm[i.sku] }))), "Você");
      if (r === "enviado") await ok(sb.from("guardiao_avisos").upsert(novos.map((i: any) => ({ chave: "ind:" + i.id, status: "enviado", destino: "Você" })))); feito.push("urgente " + r);
    }
    const velho = G.radar?.lido_em ? (agora - Date.parse(G.radar.lido_em)) / 36e5 : 0;
    if (velho >= 3 && h >= 10) feito.push("monitor " + await avisa(b, `mon:${hoje}`, dono(b), `*Monitor AdSomos parado*\n\nO Guardião está há ${Math.floor(velho)} horas sem ler o estoque.\n\nConfira o computador do Monitor.`, "Você"));
  }
  return { feito };
}
async function nomes(skus: string[]) { if (!skus.length) return {} as Record<string, string>; return Object.fromEntries((await ok(sb.from("products").select("id,nome:data->>name").in("id", [...new Set(skus)]))).map((p: any) => [p.id, p.nome])); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const q = await req.json().catch(() => ({})), seg = req.headers.get("x-push-secret");
    if (seg) { const { data: s } = await sb.from("app_secrets").select("value").eq("name", "push_webhook").maybeSingle(); if (!s?.value || s.value !== seg) return json({ error: "Não autorizado" }, 401); return json(await tick()); }
    const { data: u } = await sb.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); if (!u?.user) return json({ error: "Faça login novamente." }, 401);
    const { data: me } = await sb.from("profiles").select("role,roles,active").eq("id", u.user.id).maybeSingle();
    if (!me || me.active === false || ![me.role, ...(me.roles || [])].some((r) => ["admin", "supervisor"].includes(r))) return json({ error: "Só Administrador ou Supervisor." }, 403);
    if (q.action === "avisar") { const c = (await ok(sb.from("contagens").select("*").eq("id", String(q.id)).eq("origem", "guardiao")))[0]; if (!c) return json({ error: "Lista não encontrada" }, 404); return json({ status: await mandaLista(await base(), c) }); }
    return json({ error: "Ação desconhecida" }, 400);
  } catch (e) { console.log("erro", String((e as Error)?.message || e)); return json({ error: "Falha no Guardião" }, 500); }
});
