// Regras da lista do dia. São as mesmas da tela (gdSugere, gdVez e gdDivide no index.html): mudou lá, muda aqui.
// test/guardiao-lista.mjs confere que as duas dão o mesmo resultado.
export const CFG = { on: {}, qtd: 12, pes: 1, cr: { neg: 1, ind: 1, dev: 1, can: 1, giro: 1, par: 1 }, mes: 3, gir: 8, auto: 1, h1: 8, h2: 17, wa: { lista: 1, lemb: 1, urg: 1, res: 1 }, tel: {} };
export const comPadrao = (c) => ({ ...CFG, ...(c || {}), cr: { ...CFG.cr, ...(c?.cr || {}) }, wa: { ...CFG.wa, ...(c?.wa || {}) }, on: c?.on || {}, tel: c?.tel || {} });
const dif = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(String(b).slice(0, 10) + "T12:00:00Z")) / 864e5);
export const br2 = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/").slice(0, 5);
const N = (v) => (+v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const pc = (n) => N(n) + (Math.abs(n) === 1 ? " peça" : " peças");
export const diaDe = (t) => new Date(Date.parse(t) - 3 * 36e5).toISOString().slice(0, 10); // Brasília
const LOC = /^R(\w+)-L([AB])-([A-Z]+)-(\d+)\.([A-Z]+)$/;
const ci = (c) => [...c].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0);
export const parse = (s) => { const m = String(s || "").toUpperCase().match(LOC); return m ? { r: m[1], l: m[2], t: m[3], n: +m[4], c: m[5], ci: ci(m[5]) } : null; };
const dentro = (b, x) => String(b.r) === x.r && b.l === x.l && b.t === x.t && x.n >= +b.n1 && x.n <= +b.n2 && x.ci >= ci(b.c1) && x.ci <= ci(b.c2);
const rua = (a, b) => { const x = +a, y = +b; return Number.isNaN(x) || Number.isNaN(y) ? (Number.isNaN(x) - Number.isNaN(y)) || String(a).localeCompare(String(b)) : x - y; };

/* produtos: [{id,nome,loc}] · blocos · itens contados em 90 dias [{sku,em,por}] · radar, fila, fech e proxima da tabela guardiao
   ordens: contagens do Guardião em andamento ou de hoje · pessoas: ids que podem contar · ocupados: Set */
export function sugere({ hoje, produtos, blocos, itens, radar, cfg, fila, fech, proxima, ordens, pessoas, ocupados }) {
  const meses = (d) => { const h = hoje.split("-").map(Number), [a, m, x] = d.slice(0, 10).split("-").map(Number); return (h[0] - a) * 12 + h[1] - m - (x > h[2] ? 1 : 0); };
  const ult = new Map(), por = {};
  for (const i of itens) { if (!i.sku) continue; const u = ult.get(i.sku); if (!u || i.em > u) ult.set(i.sku, i.em); if (i.por) por[i.por] = (por[i.por] || 0) + 1; }
  const ind = new Map(); for (const i of radar?.ind || []) if (i.sku && !fech?.[i.id] && !ind.has(i.sku)) ind.set(i.sku, i.t);
  const CR = {
    neg: [100, (p) => p.sal < 0 && !p.cont && `Saldo de ${N(p.sal)}`, (p) => -p.sal],
    ind: [90, (p) => ind.get(p.sku), () => 0],
    dev: [60, (p) => { const d = radar?.devol?.[p.sku]; return d && dif(hoje, d[0]) <= 30 && d[0] > p.cont && `${d[1] === "T" ? "Troca" : "Devolução"} de ${pc(d[3])} em ${br2(d[0])}`; }, (p) => 30 - dif(hoje, radar.devol[p.sku][0])],
    can: [50, (p) => { const c = radar?.canc?.[p.sku]; return c && dif(hoje, c[0]) <= 30 && c[0] > p.cont && `Venda cancelada, ${c[1]} de ${br2(c[0])}`; }, (p) => 30 - dif(hoje, radar.canc[p.sku][0])],
    giro: [40, (p) => { const g = radar?.giro?.[p.sku]; return g && g[0] >= cfg.gir && !p.cont && `${g[0]} saídas em 30 dias`; }, (p) => radar.giro[p.sku][0]],
    par: [20, (p) => { const d = radar?.parado?.[p.sku]; return d && p.sal > 0 && !p.cont && meses(d) >= cfg.mes && `Parado há ${meses(d)} meses`; }, (p) => meses(radar.parado[p.sku])],
  };
  const L = [];
  for (const p of produtos) {
    const x = parse(p.loc), b = x && blocos.find((b) => dentro(b, x)); if (!b || (b.arm || "est") !== "est") continue;
    const u = ult.get(p.id); const q = { sku: p.id, nome: p.nome, x, loc: p.loc, sal: radar?.saldo?.[p.id], cont: u ? diaDe(u) : "" };
    q.ms = Object.keys(CR).map((k) => [k, CR[k][1](q)]).filter((m) => m[1]); L.push(q);
  }
  L.sort((a, b) => rua(a.x.r, b.x.r) || a.x.l.localeCompare(b.x.l) || a.x.n - b.x.n || a.x.ci - b.x.ci || (a.sku < b.sku ? -1 : 1));
  const by = new Map(L.map((p) => [p.sku, p])), peso = (p, k) => p.ms.filter((m) => cfg.cr[m[0]] || m[0] === k).reduce((a, m) => a + CR[m[0]][0], 0) + CR[k][2](p);
  const deHoje = ordens.filter((c) => c.dia === hoje), com = new Set(ordens.map((c) => c.para)), falta = Math.max(0, cfg.pes - deHoje.length);
  const vez = pessoas.filter((id) => cfg.on[id] && !com.has(id)).sort((a, b) => (ocupados.has(a) ? 1 : 0) - (ocupados.has(b) ? 1 : 0) || (por[a] || 0) - (por[b] || 0) || (a < b ? -1 : 1));
  const gente = Math.min(falta, vez.length); if (!gente) return { grupos: [], falta, vez };
  const n = cfg.qtd * gente, out = [], ja = new Set([...ordens.flatMap((c) => c.skus || []), ...(proxima?.fora || [])]);
  const poe = (p, extra) => { ja.add(p.sku); const ms = p.ms.filter((m) => cfg.cr[m[0]]).map((m) => m[1]); out.push({ p, ms: [...new Set([...(extra ? [extra] : []), ...ms])] }); };
  for (const [s, mo] of Object.entries(fila || {})) { const p = by.get(s); if (p && !ja.has(s) && out.length < n) poe(p, mo); }
  const fs = Object.keys(CR).filter((k) => cfg.cr[k]).map((k) => L.filter((p) => p.ms.some((m) => m[0] === k)).sort((a, b) => peso(b, k) - peso(a, k)));
  for (let anda = true; out.length < n && anda;) { anda = false; for (const f of fs) { if (out.length >= n) break; const p = f.find((p) => !ja.has(p.sku)); if (p) { poe(p); anda = true; } } }
  for (const p of L) { if (out.length >= n) break; if (!p.cont && !ja.has(p.sku)) poe(p, "Completar o ciclo"); }
  const pos = new Map(L.map((p, i) => [p.sku, i])); out.sort((a, b) => pos.get(a.p.sku) - pos.get(b.p.sku));
  const g = Math.min(gente, out.length), grupos = []; let i = 0;
  for (let k = 0; k < g; k++) { const t = Math.min(cfg.qtd, Math.ceil((out.length - i) / (g - k))); grupos.push({ id: vez[((proxima?.vez || 0) + k) % vez.length], l: out.slice(i, i + t) }); i += t; }
  return { grupos, falta, vez };
}

/* feriados nacionais, para não mandar lista quando a loja não abre */
export function feriado(dia) {
  const [a, m, d] = dia.split("-").map(Number); if (["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].includes(dia.slice(5))) return true;
  const g = a % 19, c = Math.floor(a / 100), h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30, i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11)), j = (a + Math.floor(a / 4) + i + 2 - c + Math.floor(c / 4)) % 7, l = i - j;
  const pm = 3 + Math.floor((l + 40) / 44), pd = l + 28 - 31 * Math.floor(pm / 4), n = Math.round((Date.UTC(a, m - 1, d) - Date.UTC(a, pm - 1, pd)) / 864e5);
  return n === -2 || n === -47 || n === -48 || n === 60; // sexta-feira santa, carnaval (segunda e terça) e Corpus Christi
}

/* ---------- mensagens: quem conta não recebe saldo nem motivo ---------- */
const TP = { COL: " da colmeia", GAV: " da gaveta", BIN: "" }, URL = "https://picking-serena.vercel.app/#contagem";
const pn = (n) => String(n || "").trim().split(/\s+/)[0] || "equipe";
export const txLista = (nome, primeiro, n, h2) => { const x = parse(primeiro); return `*Contagem de hoje*\n\nOi, ${pn(nome)}! Hoje é a sua vez de contar.\n${n} ${n === 1 ? "produto" : "produtos"}, até as ${h2}h.${x ? `\nComece na Rua ${x.r}, lado ${x.l}, ${x.n}.${x.c}${TP[x.t] ?? ""}.` : ""}\n\nAbra o Picking e toque em *Sua contagem do dia*:\n${URL}`; };
export const txLembrete = (nome, falta, h2) => `*${falta === 1 ? "Falta 1 produto" : `Faltam ${falta} produtos`}*\n\n${pn(nome)}, a contagem de hoje fecha às ${h2}h.\n\n${URL}`;
export const txUrgente = (l) => `*Guardião do Estoque: ${l.length === 1 ? "1 caso urgente" : l.length + " casos urgentes"}*\n${l.slice(0, 6).map((i) => `\n*${i.t}*${i.sku ? `\n${i.sku} ${i.nome || ""}`.trimEnd() : ""}\n${i.s}\n_${i.f}_\n`).join("")}${l.length > 6 ? `\nE mais ${l.length - 6}.\n` : ""}\nVer no Picking: Estoque, Guardião, Radar`;
export function txResumo(dia, l, urg) {
  const sinal = (n) => (n > 0 ? "+" : "") + N(n);
  return `*Contagem de ${br2(dia)}*\n${l.map((o) => `\n*${pn(o.nome)}*: ${o.feito} de ${o.total} contados${o.feito ? `, ${o.div.length} ${o.div.length === 1 ? "divergente" : "divergentes"}` : ""}${o.div.slice(0, 5).map((d) => `\n  ${d.sku} ${d.nome}: *${d.dif == null ? "fora do endereço" : sinal(d.dif)}*`).join("")}${o.div.length > 5 ? `\n  e mais ${o.div.length - 5}` : ""}\n`).join("")}\nIndícios urgentes em aberto: ${urg}`;
}
