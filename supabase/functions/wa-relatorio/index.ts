// Picking Serena · relatório das encomendas decididas por Compras, enviado pelo WhatsApp (Evolution API)
//  auto   -> cron das 16:30 (segunda a sexta), com novas tentativas até 16:55
//  previa -> o que sairia agora (tela de Compras)
//  enviar -> botão "Enviar agora" (Compras, Supervisor e Administrador)
// A chave da instância é guardada pela função wa-compras (app_secrets.evolution_apikey) quando chega mensagem.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import * as XLSX from "npm:xlsx@0.18.5";

const URL_ = Deno.env.get("SUPABASE_URL")!;
let KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!KEY) { try { KEY = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; } catch { /* */ } }
const sb = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------- período (Brasília, UTC-3 o ano todo) ----------
const H = 3600e3, DIA = 24 * H;
const local = (t: number) => new Date(t - 3 * H); // ler com getUTC*
const corteDe = (t: number) => { const d = local(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 19, 30); };
function corteAnterior(t: number) { let c = corteDe(t) - DIA; while ([0, 6].includes(local(c).getUTCDay())) c -= DIA; return c; }
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", ...o }).replace(",", "");

// ---------- encomendas decididas no período ----------
type Linha = { num: string; cliente: string; vendedor: string; canal: string; code: string; nome: string; item: string; marca: string; forn: string; qtd: number; quando: number; ajuste: boolean };
const SIGLAS: Record<string, string> = { TORR: "TORRALBA" };
function separarNome(nome: string) { // "ZEN - PUX. PAIO 48MM - NIQUEL" -> ZEN + PAIO 48MM - NIQUEL
  const m = nome.trim().match(/^([A-Za-zÀ-ÿ]+)\s*-\s*(.+)$/);
  const sigla = m ? m[1].toUpperCase() : "";
  return { marca: SIGLAS[sigla] || sigla, item: (m ? m[2] : nome).replace(/^PUX(?:ADOR)?\b\.?\s*/i, "").trim().toUpperCase() };
}
function linhasDe(orders: any[], P: Record<string, any>, de: number, ate: number): Linha[] {
  const out: Linha[] = [];
  const dentro = (t: number) => t > de && t <= ate;
  for (const r of orders) {
    const o = r.data || {};
    if (["excluido", "analise_compras"].includes(o.status)) continue;
    if (o.remDe && o.fase2) continue; // remessa de encomenda que já chegou
    const dec = +o.decidedAt || +o.desmAt || 0; // envio parcial do Comercial: vale o desmembramento
    const aj = o.decAdj?.done ? +o.decAdj.decidedAt || 0 : 0;
    const quando = dentro(dec) ? dec : dentro(aj) ? aj : 0;
    if (!quando) continue;
    for (const it of o.items || []) {
      const qtd = (+it.qtyEnc || 0) - (+it.qtyDec || 0);
      if (qtd <= 0 || it.compra?.st === "chegou") continue;
      const nome = String(it.name || ""), { marca, item } = separarNome(nome);
      const forn = [...new Set((it.compra?.links || []).map((l: any) => P[l.pid]?.forn).filter(Boolean))].join(" / ");
      out.push({ num: String(o.num || r.id), cliente: o.client || "", vendedor: o.seller || "", canal: o.canal === "ecommerce" ? "E-commerce" : "Venda Consultiva", code: String(it.code || ""), nome, item, marca, forn, qtd, quando, ajuste: quando !== dec });
    }
  }
  return out.sort((a, b) => a.marca.localeCompare(b.marca, "pt-BR") || a.quando - b.quando);
}
async function buscar(de: number, ate: number) {
  const orders: any[] = [];
  for (let from = 0; ; from += 500) { // a decisão grava a pré-venda: updated_at nunca é anterior a ela
    const { data, error } = await sb.from("orders").select("id,data").gte("updated_at", new Date(de).toISOString()).order("id").range(from, from + 499);
    if (error) throw new Error(error.message);
    orders.push(...data); if (data.length < 500) break;
  }
  const pids = [...new Set(orders.flatMap((r) => (r.data?.items || []).flatMap((i: any) => (i.compra?.links || []).map((l: any) => l.pid))).filter(Boolean))] as string[];
  const P: Record<string, any> = {};
  for (let i = 0; i < pids.length; i += 100) {
    const { data, error } = await sb.from("purchases").select("id,forn:data->>forn").in("id", pids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const p of data || []) P[p.id] = p;
  }
  return linhasDe(orders, P, de, ate);
}
const resumo = (L: Linha[]) => ({ pvs: new Set(L.map((l) => l.num)).size, itens: L.length, pecas: L.reduce((t, l) => t + l.qtd, 0) });

// uma mensagem por marca, no modelo de Compras: "*ENCOMENDAS ZEN 14/12*" e um item por linha, sem cliente nem pré-venda
function montarTextos(L: Linha[], ate: number) {
  const G = new Map<string, string[]>();
  for (const l of L) {
    const k = l.marca || "OUTROS";
    if (!G.has(k)) G.set(k, []);
    G.get(k)!.push(`* ${l.item} - ${l.qtd} ${l.qtd === 1 ? "pç" : "pçs"}${l.ajuste ? " (ajuste)" : ""}`);
  }
  const dia = fmt(ate, { day: "2-digit", month: "2-digit" });
  return [...G].map(([marca, itens]) => ({ marca, texto: `*ENCOMENDAS ${marca} ${dia}*\n\n${itens.join("\n")}` }));
}
function planilha(L: Linha[]) {
  const ws = XLSX.utils.json_to_sheet(L.map((l) => ({ "Pré-venda": l.num, "Cliente": l.cliente, "Vendedor": l.vendedor, "Canal": l.canal, "Código": l.code, "Item": l.nome, "Marca": l.marca, "Qtd encomenda": l.qtd, "Fornecedor": l.forn, "Decidida em": fmt(l.quando, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), "Obs.": l.ajuste ? "Ajuste" : "" })));
  ws["!cols"] = [10, 32, 14, 16, 9, 50, 12, 14, 16, 17, 9].map((w) => ({ wch: w }));
  ws["!autofilter"] = { ref: ws["!ref"]! };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Encomendas do dia");
  return XLSX.write(wb, { type: "base64", bookType: "xlsx" }) as string;
}

// ---------- Evolution ----------
async function contexto() {
  const [{ data: s }, { data: c, error }] = await Promise.all([
    sb.from("app_secrets").select("name,value").in("name", ["evolution_url", "evolution_instance", "evolution_apikey", "evolution_dono", "push_webhook"]),
    sb.from("wa_relatorio_cfg").select("*").eq("id", 1).single()]);
  if (error) throw new Error(error.message);
  const v = Object.fromEntries((s || []).map((r) => [r.name, r.value])) as Record<string, string>;
  const teste = c.modo !== "contato";
  return { v, ativo: !!c.ativo, teste, numero: String((teste ? v.evolution_dono : c.destino_numero) || ""), nome: teste ? "Seu próprio WhatsApp (teste)" : c.destino_nome || c.destino_numero || "" };
}
type Ctx = Awaited<ReturnType<typeof contexto>>;
async function evo(x: Ctx, caminho: string, body?: unknown) {
  const r = await fetch(`${x.v.evolution_url}/${caminho}/${encodeURIComponent(x.v.evolution_instance)}`, { method: body ? "POST" : "GET", headers: { apikey: x.v.evolution_apikey, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log("evolution", caminho, r.status, JSON.stringify(j).slice(0, 300)); throw new Error(r.status === 401 ? "A chave da Evolution não foi aceita" : `A Evolution recusou o envio (${r.status})`); }
  if (j?.key?.id) await sb.from("wa_msgs").upsert({ id: j.key.id, origem: "bot" });
  return j;
}
async function problema(x: Ctx): Promise<string | null> {
  if (!x.v.evolution_apikey) return "A chave da Evolution ainda não foi guardada. Ela é salva sozinha quando o WhatsApp conectado recebe ou envia uma mensagem.";
  if (!x.numero) return "Falta o número de destino.";
  try { const j = await evo(x, "instance/connectionState"); return (j?.instance?.state || j?.state) === "open" ? null : "O WhatsApp está desconectado da Evolution."; }
  catch (e) { return String((e as Error).message || e); }
}
const gravar = (id: number, p: Record<string, unknown>) => sb.from("wa_relatorio_envios").update({ ...p, updated_at: new Date().toISOString() }).eq("id", id);
async function mandar(x: Ctx, id: number, L: Linha[], ate: number, feitas: string[]) {
  try {
    const p = await problema(x); if (p) throw new Error(p);
    const ok = [...feitas]; // numa nova tentativa, não repete as marcas que já saíram
    for (const t of montarTextos(L, ate)) {
      if (ok.includes(t.marca)) continue;
      await evo(x, "message/sendText", { number: x.numero, text: t.texto });
      ok.push(t.marca); await gravar(id, { marcas_ok: ok });
    }
    await evo(x, "message/sendMedia", { number: x.numero, mediatype: "document", mimetype: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName: `encomendas-do-dia-${local(ate).toISOString().slice(0, 10)}.xlsx`, media: planilha(L) });
    await gravar(id, { status: "enviado", erro: null });
    return null;
  } catch (e) { const m = String((e as Error).message || e).slice(0, 300); await gravar(id, { status: "erro", erro: m }); return m; }
}

async function manual(x: Ctx, de: number, ate: number, por: string | null, porNome: string) {
  const L = await buscar(de, ate);
  if (!L.length) return { error: "Nenhuma encomenda decidida no período.", st: 400 };
  const { data, error } = await sb.from("wa_relatorio_envios").insert({ tipo: "manual", de: new Date(de).toISOString(), ate: new Date(ate).toISOString(), destino: x.nome, teste: x.teste, ...resumo(L), por, por_nome: porNome }).select("id").single();
  if (error) throw new Error(error.message);
  const erro = await mandar(x, data.id, L, ate, []);
  return erro ? { error: erro, st: 502 } : { ok: true, destino: x.nome, ...resumo(L) };
}

async function auto() {
  const agora = Date.now(), ate = corteDe(agora);
  if (agora < ate || [0, 6].includes(local(agora).getUTCDay())) return { ok: true, nada: "fora do horário" };
  const x = await contexto();
  if (!x.ativo) return { ok: true, nada: "desligado" };
  const iso = new Date(ate).toISOString();
  const { data: ja } = await sb.from("wa_relatorio_envios").select("*").eq("tipo", "auto").eq("ate", iso).maybeSingle();
  if (ja && (ja.status === "enviado" || ja.status === "vazio")) return { ok: true, nada: "já feito" };
  if (ja?.status === "enviando" && agora - Date.parse(ja.updated_at) < 4 * 60e3) return { ok: true, nada: "em andamento" };
  // começa onde o último envio automático parou: se um dia falhou, o seguinte leva tudo
  const { data: ult } = await sb.from("wa_relatorio_envios").select("ate").eq("tipo", "auto").in("status", ["enviado", "vazio"]).lt("ate", iso).order("ate", { ascending: false }).limit(1).maybeSingle();
  const { data: prim } = ult ? { data: null } : await sb.from("wa_relatorio_envios").select("de").eq("tipo", "auto").order("ate").limit(1).maybeSingle();
  const ini = ult?.ate || prim?.de;
  const de = ja ? Date.parse(ja.de) : ini ? Math.max(Date.parse(ini), ate - 15 * DIA) : corteAnterior(agora);
  const L = await buscar(de, ate);
  const row = { status: L.length ? "enviando" : "vazio", destino: x.nome, teste: x.teste, ...resumo(L) };
  let id = ja?.id;
  if (ja) await gravar(ja.id, { ...row, tentativas: ja.tentativas + 1 });
  else {
    const { data, error } = await sb.from("wa_relatorio_envios").insert({ ...row, tipo: "auto", de: new Date(de).toISOString(), ate: iso }).select("id").single();
    if (error) return { ok: true, nada: "outra rodada assumiu" };
    id = data.id;
  }
  if (!L.length) return { ok: true, nada: "sem encomendas" };
  const erro = await mandar(x, id, L, ate, ja?.marcas_ok || []);
  return erro ? { ok: false, erro } : { ok: true, ...resumo(L) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const seg = req.headers.get("x-push-secret");
    if (seg) {
      const { data: s } = await sb.from("app_secrets").select("value").eq("name", "push_webhook").maybeSingle();
      if (!s?.value || s.value !== seg) return json({ error: "Não autorizado" }, 401);
      if (b.action === "teste") { // só sai em modo de teste, para o próprio número conectado
        const x = await contexto();
        return x.teste ? json(await manual(x, corteAnterior(Date.now()), Date.now(), null, "Teste")) : json({ error: "Fora do modo de teste" }, 400);
      }
      return json(await auto());
    }
    const { data: u } = await sb.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!u?.user) return json({ error: "Faça login novamente." }, 401);
    const { data: me } = await sb.from("profiles").select("role,roles,active,name").eq("id", u.user.id).maybeSingle();
    const roles = [me?.role, ...((me?.roles as string[]) || [])];
    if (!me || me.active === false || !roles.some((r) => ["admin", "supervisor", "compras"].includes(r))) return json({ error: "Só Compras, Supervisor ou Administrador podem enviar o relatório." }, 403);

    const agora = Date.now(), de = corteAnterior(agora);
    const x = await contexto();
    if (b.action === "previa") {
      const [L, erro, h] = await Promise.all([buscar(de, agora), problema(x), sb.from("wa_relatorio_envios").select("tipo,status,destino,teste,pvs,itens,pecas,erro,por_nome,ate,created_at,updated_at").order("created_at", { ascending: false }).limit(5)]);
      return json({ de, ate: agora, ...resumo(L), textos: montarTextos(L, agora).map((t) => t.texto), destino: x.nome, numero: x.numero, teste: x.teste, ativo: x.ativo, problema: erro, envios: h.data || [] });
    }
    if (b.action === "enviar") {
      // o destino mostrado na tela é o que vale: se mudou enquanto a janela estava aberta, pede para conferir
      if (String(b.numero || "") !== x.numero) return json({ error: "O destino mudou. Feche e abra de novo para conferir." }, 409);
      const { data: rec } = await sb.from("wa_relatorio_envios").select("id").eq("tipo", "manual").in("status", ["enviando", "enviado"]).gte("created_at", new Date(agora - 30e3).toISOString()).limit(1);
      if (rec?.length) return json({ error: "Um relatório acabou de ser enviado. Aguarde 30 segundos." }, 429);
      const r = await manual(x, de, agora, u.user.id, me.name || "");
      return json(r, (r as any).st || 200);
    }
    return json({ error: "Ação desconhecida" }, 400);
  } catch (e) { console.log("erro", String((e as Error)?.message || e)); return json({ error: "Não foi possível gerar o relatório agora." }, 500); }
});
