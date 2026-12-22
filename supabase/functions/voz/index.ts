// Picking Serena · Busca de puxador por voz (painel da TV Box do showroom)
//  POST {key, audio, mime?}  -> transcreve a fala (OpenAI) e busca nos produtos do Picking
//  POST {key, texto}         -> só a busca (digitação / teste no PC)
//  Resposta: {texto, itens:[{code,name,loc,ean}]}  (até 4, o primeiro é o mais provável)
//  A chave é a mesma do link do painel do showroom (app_secrets.showroom_key).
//  Chave da OpenAI: app_secrets.openai_api_key (a mesma do WhatsApp de Compras). Publicar com verify_jwt = false.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";

const URL_ = Deno.env.get("SUPABASE_URL")!;
let KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
if (!KEY) { try { KEY = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; } catch { /* */ } }
const sb = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
// chave da OpenAI: a mesma do WhatsApp de Compras (app_secrets.openai_api_key); o segredo OPENAI_API_KEY, se existir, tem prioridade
let OPENAI = Deno.env.get("OPENAI_API_KEY") || "";
async function chaveOpenai() {
  if (OPENAI) return OPENAI;
  const { data } = await sb.from("app_secrets").select("value").eq("name", "openai_api_key").maybeSingle();
  OPENAI = String(data?.value || "");
  return OPENAI;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const igual = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

// ---------- catálogo (cache de 10 min na memória da função) ----------
type Prod = { code: string; name: string; loc: string; ean: string; forn: string[]; t: string[]; f: string[]; nt: number };
let CAT: Prod[] = [], CAT_EM = 0, DICA = "", FAMILIAS = "", VOCAB = "";
const DF = new Map<string, number>(); // em quantos produtos cada palavra aparece
async function catalogo(): Promise<Prod[]> {
  if (CAT.length && Date.now() - CAT_EM < 600_000) return CAT;
  const out: Prod[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from("products").select("id,data").range(de, de + 999);
    if (error) throw error;
    for (const r of data || []) {
      const d = (r.data || {}) as Record<string, unknown>;
      const name = String(d.name || ""); if (!name) continue;
      const forn = Array.isArray(d.forn) ? (d.forn as string[]).map((x) => String(x).split("|").pop() || "") : [];
      out.push({ code: String(d.code || r.id), name, loc: String(d.loc || ""), ean: String(d.ean || ""), forn, t: toks(name + " " + forn.join(" ")), f: toks(name + " " + forn.join(" ")).map(fon), nt: toks(name).length });
    }
    if (!data || data.length < 1000) break;
  }
  CAT = out; CAT_EM = Date.now();
  DF.clear(); for (const p of out) for (const t of new Set(p.t)) DF.set(t, (DF.get(t) || 0) + 1);
  // todas as palavras que aparecem nos nomes (pega modelos cadastrados fora do padrão "MARCA - PUX. MODELO - ...", como TRELIS)
  VOCAB = [...DF.keys()].filter((t) => /^[a-z]{3,}$/.test(t)).sort().join(" ").toUpperCase();
  // lista compacta de modelos (marca: modelo [medidas]) para o intérprete entender o que foi falado
  const fam = new Map<string, Set<string>>();
  for (const p of out) {
    const partes = p.name.split(/\s+-\s+/);
    const marca = (partes[0] || "").trim();
    let mod = (partes[1] || "").replace(/^PUX\.?\s*/i, "");
    const med = (p.name.match(/(\d{2,3}(?:\/\d{2,3})?)\s*MM/i) || [])[1] || "";
    mod = mod.replace(/\b\d{2,3}(\/\d{2,3})?\s*MM\b/ig, "").replace(/^\d{3,5}\s+/, "").replace(/\b[A-Z]{0,3}\d{3,}\b/g, "").replace(/\s+/g, " ").trim();
    if (!mod) continue;
    const k = marca + ": " + mod;
    if (!fam.has(k)) fam.set(k, new Set());
    if (med) fam.get(k)!.add(med);
  }
  FAMILIAS = [...fam.entries()].sort().map(([k, m]) => k + (m.size ? " [" + [...m].join(",") + "]" : "")).join("\n");
  // dica de vocabulário para a transcrição: marcas e nomes de modelos mais comuns
  const cont = new Map<string, number>();
  for (const p of out) {
    const m = p.name.replace(/^[A-Z ]+?-\s*/, "").replace(/PUX\.?\s*/g, "").split(/[\s\-]+/);
    for (const w of m) if (/^[A-ZÀ-Ú]{4,}$/.test(w) && !/DOURADO|ESCOVADO|CROMADO|PRETO|BRANCO|FOSCO|BRONZE|NIQUEL|GRAFITE|MATTE|COBRE|MARROM|COURO|PONTO|CONCHA|EMBUTIR|BASE|LISO|TOTAL/.test(w)) cont.set(w, (cont.get(w) || 0) + 1);
  }
  const top = [...cont.entries()].sort((a, b) => b[1] - a[1]).slice(0, 120).map(([w]) => w[0] + w.slice(1).toLowerCase());
  DICA = "Zen, Torralba, Italyline, Jador, " + top.slice(0, 80).join(", ") + ", dourado, gold, escovado, cromado, preto fosco, níquel, bronze, rosé, grafite, 96 mm, 128 mm, 160 mm, 192 mm.";
  return out;
}

// ---------- texto → tokens ----------
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ");
const UN: Record<string, number> = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, mil: 1000 };
const DIG = ["zero", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove"];
function numeros(t: string) {
  t = t.replace(/\b(?:(?:zero|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\s+){2,}(?:zero|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\b/g,
    (m) => m.split(/\s+/).map((x) => DIG.indexOf(x === "uma" ? "um" : x === "duas" ? "dois" : x)).join(""));
  // Cada número segue centena > dezena > unidade; quando a ordem quebra, começou outro número.
  // Assim código falado em pedaços junta certo: "cento e dois noventa" = 102 90 = 10290; "dez duzentos e noventa" = 10 290.
  const classe = (v: number) => v >= 100 ? 3 : v >= 20 ? 2 : v >= 10 ? 1.5 : 1;
  const out: string[] = []; let acc: number | null = null, ult = 9;
  const flush = () => { if (acc !== null) { out.push(String(acc)); acc = null; } ult = 9; };
  for (const x of t.split(/\s+/)) {
    if (x in UN) {
      const v = UN[x];
      if (v === 1000) { acc = (acc || 1) * 1000; ult = 9; continue; }
      const c = classe(v);
      if (acc !== null && (c >= ult || (ult === 1.5 && c === 1) || v === 0 || ult === 0)) flush();
      acc = (acc || 0) + v; ult = v === 0 ? 0 : c;
    }
    else if (x === "e" && acc !== null) { /* "cento e vinte" */ }
    else { flush(); out.push(x); }
  }
  flush();
  return out.join(" ").replace(/(\d)\s+(?=\d)/g, "$1");
}
const SIN: Record<string, string> = { ouro: "dourado", dourada: "dourado", gold: "dourado", niquelado: "niquel", niq: "niquel", escovada: "escovado", esc: "escovado", cromada: "cromado", cromo: "cromado", preta: "preto", branca: "branco", milimetros: "mm", milimetro: "mm", italyline: "italy", line: "italy", matte: "fosco", fosca: "fosco", rose: "rose", acetinado: "acet", acetinada: "acet", escovad: "escovado", milimetros: "mm" };
const PARA = new Set(["pux", "puxador", "puxadores", "de", "do", "da", "o", "a", "e", "com", "s", "us", "modelo", "tamanho", "codigo", "quero", "preciso", "tem", "ver", "me", "mostra", "um", "uma", "ola", "oi", "serena", "por", "favor", "o", "esse", "este", "qual"]);
// separa letras de números ("dourado001" -> "dourado" "001"), tira os "001" de cadastro e aplica sinônimos
function toks(s: string) {
  return norm(s).replace(/(\d+)\s*mm\b/g, "$1").replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2")
    .split(/\s+/).filter(Boolean).filter((t) => !/^0\d+$/.test(t)).map((t) => SIN[t] || t).filter((t) => !PARA.has(t));
}
// som da palavra: grafias de nomes estrangeiros batem com o que é falado (Phenix = Fênix, Tellus = Telus, Kenn = Ken)
function fon(t: string) {
  if (/^\d+$/.test(t)) return t;
  return t.replace(/ph/g, "f").replace(/th/g, "t").replace(/qu/g, "c").replace(/ch/g, "x").replace(/sh/g, "x")
    .replace(/y/g, "i").replace(/w/g, "v").replace(/k/g, "c").replace(/z/g, "s").replace(/ss/g, "s")
    .replace(/h/g, "").replace(/(.)\1+/g, "$1");
}
function lev(a: string, b: string) { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, i) => i); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; }

function buscar(cat: Prod[], texto: string, n = 4, min = 0.34) {
  const q = toks(numeros(norm(texto)));
  if (!q.length) return [];
  const crus = norm(numeros(norm(texto))).split(/\s+/).filter((w) => w.length > 3 && !PARA.has(w)); // palavras como foram faladas
  const qd = q.filter((t) => /^\d{4,}$/.test(t));
  const exato = cat.find((p) => qd.includes(p.code) || (p.ean && qd.includes(p.ean)));
  if (exato) return [exato, ...cat.filter((p) => p !== exato && p.name.split(" - ")[1] === exato.name.split(" - ")[1]).slice(0, 3)];
  // palavra rara no catálogo (nome do modelo: "disk", "seixo") pesa o dobro de palavra comum (acabamento, medida, "p", "g")
  const peso = q.map((t) => /^\d+$/.test(t) ? 1 : (DF.get(t) || 0) <= Math.max(8, cat.length * 0.012) ? 2 : 1);
  const total = peso.reduce((a, b) => a + b, 0);
  const r = cat.map((p) => {
    let s = 0, usados = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const t = q[qi];
      let best = 0;
      const ft = fon(t);
      for (let k = 0; k < p.t.length; k++) {
        const u = p.t[k];
        if (ft.length >= 3 && ft === p.f[k] && t !== u) { best = Math.max(best, 1.1); continue; }
        if (t === u) { best = /^\d+$/.test(t) ? 1.4 : 1.2; break; }
        if (!/^\d/.test(t) && t.length > 3 && u.length > 3) { const r2 = 1 - lev(t, u) / Math.max(t.length, u.length); if (r2 >= 0.72) best = Math.max(best, r2); }
        else if (t.length >= 3 && u.startsWith(t)) best = Math.max(best, 0.6);
        if (!/^\d/.test(t) && u.length >= 3 && t.startsWith(u)) best = Math.max(best, 0.9);
        if (!/^\d/.test(t) && p.f[k].length >= 4 && ft.startsWith(p.f[k])) best = Math.max(best, 0.9); // "disque" soa como DISK
      }
      s += best * peso[qi];
      if (best > 0) usados++;
    }
    // desempate: entre os que batem igual, o nome com menos palavras sobrando (mais exato) vem antes
    const sobra = Math.max(0, p.nt - usados - 1); // a marca pode sobrar
    const nn = norm(p.name);
    const literal = crus.filter((w) => nn.includes(w)).length * 0.01; // "dourado" falado prefere DOURADO a GOLD
    return { p, s: s / total - sobra * 0.012 + literal };
  }).filter((x) => x.s >= min).sort((a, b) => b.s - a.s);
  return r.slice(0, n).map((x) => x.p);
}

async function transcrever(b64: string, mime: string) {
  const chave = await chaveOpenai();
  if (!chave) throw new Error("Falta a chave da OpenAI no Picking.");
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bytes.length > 3_000_000) throw new Error("Áudio grande demais.");
  const ext = /webm/.test(mime) ? "webm" : /ogg/.test(mime) ? "ogg" : /mp4|m4a/.test(mime) ? "m4a" : "wav";
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type: mime || "audio/wav" }), "fala." + ext);
  fd.append("model", "gpt-4o-transcribe");
  fd.append("language", "pt");
  fd.append("prompt", DICA);
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + chave }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("openai", r.status, JSON.stringify(j).slice(0, 500), "bytes", bytes.length, mime); throw new Error("Transcrição falhou: " + (j?.error?.message || r.status)); }
  const txt = String(j.text || "").trim();
  // com áudio vazio/baixo o modelo às vezes devolve a própria lista de dicas: descarta
  if (txt.length > 140 || /torralba, italyline|italyline, jador/i.test(txt)) return "";
  return txt;
}

// ---------- IA que escolhe o puxador (GPT) ----------
// As regras acima só juntam os candidatos; quem decide qual produto a pessoa pediu é o modelo,
// olhando a fala, os candidatos e a lista de modelos da loja. Se a IA falhar, vale a ordem das regras.
const MODELO_IA = ["gpt-4.1", "gpt-4.1-mini"];
async function escolherIA(cat: Prod[], texto: string): Promise<{ itens: Prod[]; nota: string } | null> {
  const chave = await chaveOpenai();
  if (!chave) return null;
  const cands = buscar(cat, texto, 40, 0.12);
  const sistema = "Você atende o balcão de uma loja de puxadores de móveis. Recebe a FALA de uma pessoa (transcrição automática, pode ter erros de " +
    "grafia, palavras grudadas ou nomes escritos pelo som: \"K128 Gold\" = Ken 128 Gold; \"Fênix\" = Phenix; \"Telus\" = Tellus; \"Disque\" = Disk) " +
    "e uma lista de CANDIDATOS do cadastro (código | nome). Escolha o produto que a pessoa pediu.\n" +
    "Regras:\n" +
    "1. Primeiro descubra qual MODELO foi falado: compare o SOM da palavra falada com os nomes dos candidatos e com as listas abaixo " +
    "(ex.: \"Dredes\" ou \"Treres\" = TRELIS; \"Naicu\" = NAICO). O modelo é o que mais importa; depois a medida (mm, ou P/M/G); depois o acabamento.\n" +
    "2. Só escolha um candidato se o nome do modelo dele soa como o que foi falado. Ter o mesmo acabamento ou a mesma medida NÃO basta: " +
    "nunca escolha um produto de outro modelo só porque é dourado, preto etc.\n" +
    "3. Dourado e gold são acabamentos diferentes: se a pessoa disse \"dourado\", prefira DOURADO; se disse \"gold\", prefira GOLD. " +
    "NIQ = níquel; ESC = escovado; ACET = acetinado.\n" +
    "4. Se o modelo existe nos candidatos mas não naquela medida ou acabamento exatos, escolha o mais próximo do MESMO modelo.\n" +
    "5. Se nenhum candidato é do modelo falado, ache nas listas abaixo a palavra de som mais parecido e devolva em \"busca\" o texto " +
    "\"MODELO MEDIDA ACABAMENTO\" com o modelo escrito exatamente como na lista, deixando \"codigo\" vazio.\n" +
    "6. Se não der para saber o modelo, ou a fala não é pedido de puxador, devolva tudo vazio (é melhor não achar do que mostrar o produto errado). " +
    "Descrição sem nome de modelo (\"redondinho preto pequeno\") pode escolher o candidato que mais combina.\n" +
    "7. Nunca invente código: só use código que está nos candidatos.\n" +
    "Responda SOMENTE JSON: {\"modelo\":\"\",\"codigo\":\"\",\"busca\":\"\"} (em \"modelo\", o modelo que você entendeu).\n\n" +
    "MODELOS DA LOJA (MARCA: modelo [medidas em mm]):\n" + FAMILIAS + "\n\nTODAS AS PALAVRAS DOS NOMES DO CADASTRO:\n" + VOCAB;
  const usuario = "FALA: " + JSON.stringify(texto) + "\n\nCANDIDATOS:\n" + (cands.map((p) => p.code + " | " + p.name).join("\n") || "(nenhum)");
  for (const model of MODELO_IA) {
    let r: Response;
    try {
      r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST", signal: AbortSignal.timeout(12000),
        headers: { Authorization: "Bearer " + chave, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0, max_tokens: 100, response_format: { type: "json_object" },
          messages: [{ role: "system", content: sistema }, { role: "user", content: usuario }] }),
      });
    } catch (e) { console.error("ia", model, String(e)); return null; }
    const j = await r.json().catch(() => ({}));
    if (r.status === 404 || r.status === 403) { console.error("ia", model, r.status); continue; } // modelo indisponível nesta conta: tenta o próximo
    if (!r.ok) { console.error("ia", model, r.status, JSON.stringify(j).slice(0, 300)); return null; }
    try {
      const o = JSON.parse(String(j.choices?.[0]?.message?.content || "{}"));
      const cod = String(o.codigo || "").trim(), busca = String(o.busca || "").trim();
      const achou = cod ? cands.find((p) => p.code === cod) : undefined;
      if (achou) return { itens: [achou, ...cands.filter((p) => p !== achou).slice(0, 3)], nota: "ia escolheu " + cod + " (" + String(o.modelo || "") + ")" };
      if (busca) {
        // só valem produtos do modelo que a IA entendeu; se esse modelo não existe no cadastro, não mostra nada
        const mt = toks(String(o.modelo || "")).filter((t) => !/^\d+$/.test(t));
        const doModelo = mt.length ? cat.filter((p) => mt.every((t) => p.t.includes(t))) : [];
        if (doModelo.length) { const l = buscar(doModelo, busca, 4, 0); return { itens: l.length ? l : doModelo.slice(0, 4), nota: "ia buscou " + JSON.stringify(busca) }; }
        return { itens: [], nota: "ia: modelo fora do cadastro " + JSON.stringify(busca) };
      }
      return { itens: [], nota: "ia: nada (" + String(o.modelo || "") + ")" };
    } catch { return null; }
  }
  return null;
}
// código ou EAN falado/digitado e existente: é certeza, não precisa de IA
function codigoExato(cat: Prod[], texto: string) {
  const qd = toks(numeros(norm(texto))).filter((t) => /^\d{4,}$/.test(t));
  return qd.length ? cat.some((p) => qd.includes(p.code) || (!!p.ean && qd.includes(p.ean))) : false;
}

// ---------- estruturas do estoque (para o mapa 2D) ----------
let BLK: unknown[] = [], BLK_EM = 0;
async function estruturas(): Promise<unknown[]> {
  if (BLK.length && Date.now() - BLK_EM < 600_000) return BLK;
  const { data, error } = await sb.from("blocks").select("data");
  if (error) throw error;
  BLK = (data || []).map((r) => r.data); BLK_EM = Date.now();
  return BLK;
}

// ---------- preço de venda: feed público da Magazord (Google Shopping), o mesmo XML das fotos ----------
type Preco = { preco: number; de: number | null };
let PRECO = new Map<string, Preco>(), PRECO_EM = 0, PRECO_TENTOU = 0, PRECO_LENDO: Promise<Map<string, Preco>> | null = null;
const FEEDS = ["https://serenapuxadores.painel.magazord.com.br", "https://www.serenapuxadores.com.br"];
const tagX = (b: string, t: string) => {
  const m = b.match(new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">", "i"));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : "";
};
const valor = (v: string) => { const n = Number(String(v).replace(/[^\d.,]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return n > 0 ? n : 0; };
function lerFeed(xml: string): Map<string, Preco> {
  const out = new Map<string, Preco>(), pref = new Set<string>();
  for (const b of xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/gi) || []) {
    const id = tagX(b, "g:id") || tagX(b, "id"); const base = id.split("-")[0].trim();
    if (!base) continue;
    const cheio = valor(tagX(b, "g:price") || tagX(b, "price")), promo = valor(tagX(b, "g:sale_price") || tagX(b, "sale_price"));
    if (!cheio && !promo) continue;
    const p: Preco = promo && (!cheio || promo < cheio) ? { preco: promo, de: cheio || null } : { preco: cheio, de: null };
    const eh001 = /-001-U$/i.test(id);
    if (!out.has(base) || (eh001 && !pref.has(base))) { out.set(base, p); if (eh001) pref.add(base); }
  }
  return out;
}
function precos(): Promise<Map<string, Preco>> {
  if (PRECO.size && Date.now() - PRECO_EM < 6 * 3600_000) return Promise.resolve(PRECO);
  if (PRECO_LENDO) return PRECO_LENDO;
  if (!PRECO.size && Date.now() - PRECO_TENTOU < 300_000) return Promise.resolve(PRECO);
  PRECO_TENTOU = Date.now();
  PRECO_LENDO = (async () => {
    for (const base of FEEDS) {
      try {
        const r = await fetch(base + "/feed/?operation=googleshopping", { signal: AbortSignal.timeout(40_000) });
        if (!r.ok) { console.warn("feed", base, r.status); continue; }
        const m = lerFeed(await r.text());
        console.log("feed de preços:", base, m.size, "produtos");
        if (m.size) { PRECO = m; PRECO_EM = Date.now(); break; }
      } catch (e) { console.warn("feed", base, String(e)); }
    }
    PRECO_LENDO = null;
    return PRECO;
  })();
  return PRECO_LENDO;
}
const ate = <T,>(p: Promise<T>, ms: number, padrao: T) => Promise.race([p, new Promise<T>((z) => setTimeout(() => z(padrao), ms))]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const { data: s } = await sb.from("app_secrets").select("value").eq("name", "showroom_key").maybeSingle();
    const k = String(b?.key || "");
    if (!s?.value || !k || !igual(k, String(s.value))) return json({ error: "Link do painel inválido." }, 401);
    if (b?.estrutura) { precos(); return json({ blocos: await estruturas() }); }
    if (b?.preco) { const m = await ate(precos(), 25_000, PRECO); return json({ preco: m.get(String(b.preco).split("-")[0]) || null }); }
    const cat = await catalogo();
    let texto = String(b?.texto || "").trim();
    if (!texto && b?.audio) texto = await transcrever(String(b.audio), String(b.mime || "audio/wav"));
    if (!texto) return json({ texto: "", itens: [] });
    let achados: Prod[] = [], nota = "regras";
    if (codigoExato(cat, texto)) { achados = buscar(cat, texto); nota = "código"; }
    else {
      let ia: Awaited<ReturnType<typeof escolherIA>> = null;
      try { ia = await escolherIA(cat, texto); } catch (e) { console.error("ia", String(e)); }
      if (ia) { achados = ia.itens; nota = ia.nota; } else achados = buscar(cat, texto);
    }
    const pm = await ate(precos(), 6_000, PRECO);
    const itens = achados.map(({ code, name, loc, ean }) => ({ code, name, loc, ean, ...(pm.get(code.split("-")[0]) || {}) }));
    console.log("voz ouviu:", JSON.stringify(texto), "|", nota, "->", itens.map((i) => i.code).join(",") || "nada");
    return json({ texto, itens });
  } catch (e) {
    console.error("voz:", e instanceof Error ? e.stack || e.message : String(e));
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
