/* =====================================================================
   Picking Serena · camada de dados (Supabase)
   Fornece login e a interface de dados usada pelo app:
   claude.use("db" | "user" | "downloads") -> objetos com a mesma forma
   que o app já usa (collection().onSnapshot, doc().set/update/delete...).
   ===================================================================== */
(function(){
  const cfg = window.PS_CONFIG || {};
  if(!window.supabase || !cfg.SUPABASE_URL || /SEU-PROJETO/.test(cfg.SUPABASE_URL)){
    document.addEventListener("DOMContentLoaded", ()=>{ document.body.insertAdjacentHTML("afterbegin",
      `<div style="background:#C0392B;color:#fff;padding:12px 16px;font:600 14px system-ui">Configure o Supabase em js/config.js (URL e chave anon) antes de usar o sistema.</div>`); });
    window.claude = { use: async ()=>null };
    return;
  }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:true } });
  window.psSupabase = sb;

  /* Saída da colmeia pelo celular sem login: link de uso único (#cm=<código>) gerado por quem está logado no computador */
  const rpcJ = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if(error) throw new Error(error.message || "Falha de conexão"); return data; };
  const HV_TOKEN = (location.hash.match(/^#cm=([A-Za-z0-9_-]{20,})$/) || [])[1] || null;
  window.psHive = {
    token: HV_TOKEN,
    create: (oid, how) => rpcJ("create_hive_token", { p_oid: oid, p_how: how }),
    info: t => rpcJ("hive_token_info", { p_token: t }),
    confirm: (t, colmeia) => rpcJ("hive_token_confirm", { p_token: t, p_colmeia: colmeia })
  };
  /* NF do e-commerce (faturada pelo programa Faturamento Serena): DANFE simplificada → pedido, e pedido da etiqueta de transporte */
  window.psNf = {
    porChave: chave => rpcJ("ps_nf_pedido", { p_chave: String(chave || "") }),
    info: ids => rpcJ("ps_nf_info", { p_mz_ids: (ids || []).map(String) }),
    pedirEtiqueta: (mzId, reimprimir) => rpcJ("ps_pedir_etiqueta", { p_mz_id: String(mzId), p_reimprimir: !!reimprimir }),
    etiqueta: mzId => rpcJ("ps_nf_etiqueta", { p_mz_id: String(mzId) }), // liberada | a_liberar (Mercado Livre) + detalhes do envio
    /* tenta agora: o servidor consulta o Mercado Livre e (se não for só consulta) tenta baixar a etiqueta; espera a resposta por até 20 s */
    async tentar(mzId, soConsulta){
      const id = await rpcJ("ps_tentar_etiqueta", { p_mz_id: String(mzId), p_so_consulta: !!soConsulta }); let st = null;
      for(let i = 0; i < 20; i++){ await new Promise(z => setTimeout(z, 1000)); try{ st = await this.etiqueta(mzId); }catch(e){ continue; } if(st?.etiqueta === "liberada" || st?.etiqueta_det?.tent?.id === id) break; }
      return st;
    }
  };
  /* Fotos dos produtos: a mesma tabela do "Vendas ao vivo" do Painel de Envios (projeto Supabase do Painel, só leitura de código -> URL) */
  window.psImg = (cfg.PAINEL_SUPABASE_URL && cfg.PAINEL_ANON_KEY) ? {
    async get(codigos){
      const r = await fetch(cfg.PAINEL_SUPABASE_URL + "/rest/v1/rpc/pe_imagens_produtos", { method:"POST",
        headers:{ "Content-Type":"application/json", apikey:cfg.PAINEL_ANON_KEY, Authorization:"Bearer "+cfg.PAINEL_ANON_KEY },
        body: JSON.stringify({ p_codigos:(codigos||[]).map(String).slice(0,200) }) });
      if(!r.ok) throw new Error("fotos "+r.status);
      return await r.json();
    }
  } : null;
  /* Recebimento de UMA nota pelo celular sem login (#rc=<código>) */
  const RC_TOKEN = (location.hash.match(/^#rc=([A-Za-z0-9_-]{20,})$/) || [])[1] || null;
  window.psRc = {
    token: RC_TOKEN,
    create: nf => rpcJ("create_nf_token", { p_nf: nf }),
    info: t => rpcJ("nf_token_info", { p_token: t }),
    write: (t, table, id, data) => rpcJ("nf_token_write", { p_token: t, p_table: table, p_id: id, p_data: data })
  };
  /* Painel do showroom sem login (#showroom=<chave>): só lê os pedidos de cliente na loja */
  const SR_KEY = (location.hash.match(/^#showroom=([A-Za-z0-9_-]{16,})$/) || [])[1] || null;
  window.psShowroom = {
    key: SR_KEY,
    feed: () => rpcJ("showroom_feed", { p_key: SR_KEY }),
    /* aviso em tempo real, sem dados: só diz que algo mudou; a lista vem da feed */
    ch: null,
    watch(onMudou, onLigado){
      if(this.ch) sb.removeChannel(this.ch);
      const ch = this.ch = sb.channel("showroom-avisos").on("broadcast", { event:"mudou" }, () => onMudou());
      ch.subscribe(st => { if(this.ch === ch) onLigado(st === "SUBSCRIBED"); });
    },
    vivo(){ return !!this.ch && ["joined","joining"].includes(this.ch.state); },
    link: rotate => rpcJ("showroom_key", { p_rotate: !!rotate })
  };
  /* Painel da expedição (TV) sem login (#tv=<chave>): entra sozinho com a conta "Painel TV · Expedição" */
  const TV_KEY = (location.hash.match(/^#tv=([A-Za-z0-9_-]{16,})$/) || [])[1] || null;
  const TV_EMAIL = "painel.tv@usuarios.picking-serena.invalid";
  window.psTvLink = { key: TV_KEY, link: rotate => rpcJ("tv_key", { p_rotate: !!rotate }) };
  /* Liberação do gestor: produto bipado que não pertence ao pedido (senha conferida no servidor, com hash) */
  window.psLib = {
    check: senha => rpcJ("liberacao_check", { p_senha: senha }),
    status: () => rpcJ("liberacao_status", {}),
    set: senha => rpcJ("liberacao_set", { p_senha: senha }),
    /* conferência sem ler o EAN: confere a senha e grava o motivo em "Produtos para cadastrar EAN" */
    digitacao: (senha, dados) => rpcJ("liberacao_digitacao", { p_senha: senha, p_dados: dados }),
    pendencias: async () => { const { data, error } = await sb.from("ean_pendencias").select("*").is("resolvido_em", null).order("criado_em", { ascending:false }).limit(300); if(error) throw new Error(error.message); return data; },
    resolver: codigo => rpcJ("ean_pendencia_ok", { p_codigo: codigo })
  };
  /* Contagem de estoque (inventário): tabelas contagens, contagem_itens e contagem_divergencias (supabase/contagem.sql) */
  const ctq = async q => { const { data, error } = await q; if(error) throw new Error(error.message || "Falha de conexão"); return data; };
  window.psCont = {
    /* em andamento + finalizadas dos últimos 90 dias */
    async load(){
      const desde = new Date(Date.now() - 90*864e5).toISOString();
      const cs = await ctq(sb.from("contagens").select("*").or(`status.eq.and,criado_em.gte."${desde}"`).order("criado_em", { ascending:false }).limit(300));
      const ids = cs.map(c => c.id); let its = [];
      for(let i = 0; i < ids.length; i += 50){
        const p = ids.slice(i, i+50); let from = 0;
        for(;;){ const d = await ctq(sb.from("contagem_itens").select("*").in("contagem_id", p).order("contagem_id").order("endereco").order("sku").range(from, from+999)); its = its.concat(d); if(d.length < 1000) break; from += 1000; }
      }
      const divs = await ctq(sb.from("contagem_divergencias").select("*").or(`status.in.(saldo,aguarda,ajuste,fora),em.gte."${desde}"`).order("em", { ascending:false }).limit(2000));
      return { contagens: cs, itens: its, divs };
    },
    criar: row => ctq(sb.from("contagens").insert(row).select().single()),
    atualizar: (id, patch) => ctq(sb.from("contagens").update(patch).eq("id", id)),
    excluir: id => ctq(sb.from("contagens").delete().eq("id", id)),
    gravarItem: row => ctq(sb.from("contagem_itens").upsert(row).select().single()),
    apagarItem: (cid, endereco, sku) => ctq(sb.from("contagem_itens").delete().eq("contagem_id", cid).eq("endereco", endereco).eq("sku", sku)),
    async gravarDiv(row){
      const ab = await ctq(sb.from("contagem_divergencias").select("id").eq("contagem_id", row.contagem_id).eq("sku", row.sku).in("status", ["saldo","aguarda","ajuste","fora"]).limit(1));
      if(ab.length) return ctq(sb.from("contagem_divergencias").update(row).eq("id", ab[0].id).select().single());
      return ctq(sb.from("contagem_divergencias").insert(row).select().single());
    },
    atualizarDiv: (id, patch) => ctq(sb.from("contagem_divergencias").update(patch).eq("id", id).select().single()),
    /* saldo físico e reservado do AdSomos, pela extensão (até 20 s). Erro: EXTENSAO_OFFLINE, ADSOMOS_FECHADO ou tempo esgotado */
    async saldo(sku){
      const { data:id, error } = await sb.rpc("estoque_solicitar", { p_produto: String(sku), p_tipo: "saldo" });
      if(error) throw new Error(/EXTENSAO_OFFLINE/.test(error.message) ? "A extensão do AdSomos não está ligada" : /ADSOMOS_FECHADO/.test(error.message) ? "O AdSomos não está aberto no computador da extensão" : (error.message || "Falha na consulta"));
      const ate = Date.now() + 20000;
      while(Date.now() < ate){
        await new Promise(r => setTimeout(r, 700));
        const { data:c } = await sb.from("estoque_consultas").select("status,fisico,reservado,erro").eq("id", id).maybeSingle();
        if(!c || c.status === "pendente" || c.status === "processando") continue;
        if(c.status === "erro") throw new Error(c.erro || "O AdSomos não respondeu");
        return { fisico: +c.fisico || 0, reservado: +c.reservado || 0 };
      }
      throw new Error("O AdSomos não respondeu a tempo");
    },
    /* avisa qualquer mudança nas três tabelas */
    watch(cb){
      const ch = sb.channel("contagem-" + uid());
      ["contagens","contagem_itens","contagem_divergencias"].forEach(t => ch.on("postgres_changes", { event:"*", schema:"public", table:t }, p => cb(t, p)));
      ch.subscribe(st => { if(st === "SUBSCRIBED") cb("ligado", null); });
      return () => sb.removeChannel(ch);
    }
  };
  /* Guardião do Estoque: tabela guardiao (supabase/guardiao_tela.sql) */
  window.psGd = {
    async load(){ return Object.fromEntries((await ctq(sb.from("guardiao").select("id,dados"))).map(r => [r.id, r.dados])); },
    salvar: (id, dados) => ctq(sb.from("guardiao").upsert({ id, dados })),
    async fotos(){ return Object.fromEntries((await ctq(sb.from("pessoa_fotos").select("id,foto"))).map(r => [r.id, r.foto])); },
    salvarFoto: (id, foto) => foto ? ctq(sb.from("pessoa_fotos").upsert({ id, foto, updated_at:new Date().toISOString() })) : ctq(sb.from("pessoa_fotos").delete().eq("id", id)),
    tv: () => ctq(sb.rpc("guardiao_tv")),
    async avisar(id){ const { data, error } = await sb.functions.invoke("guardiao", { body:{ action:"avisar", id } }); if(error) throw new Error(error.message); return data; },
    watch(cb){ const ch = sb.channel("guardiao-" + uid()); ch.on("postgres_changes", { event:"*", schema:"public", table:"guardiao" }, () => cb()); ch.subscribe(); return () => sb.removeChannel(ch); }
  };
  /* Rastreio do estoque por local: tabelas estoque_locais, estoque_saldos, estoque_movs, estoque_colmeia_vazia (supabase/rastreio.sql) */
  const estErr = m => /SALDO_INSUFICIENTE:(\d+)/.test(m) ? `Só tem ${m.match(/SALDO_INSUFICIENTE:(\d+)/)[1]} pç nesse local` : /LOCAL_NAO_CADASTRADO/.test(m) ? "Endereço de reposição não cadastrado" : /LOCAL_COM_PECAS/.test(m) ? "Esse endereço ainda tem peças" : /SEM_PERMISSAO/.test(m) ? "Seu nível não permite essa movimentação" : /MESMO_LOCAL/.test(m) ? "Origem e destino são o mesmo local" : (m || "Falha de conexão");
  const estq = async q => { const { data, error } = await q; if(error) throw new Error(estErr(error.message)); return data; };
  window.psEst = {
    async load(){
      const all = async (t, ord) => { let out = [], from = 0; for(;;){ const d = await estq(sb.from(t).select("*").order(ord).range(from, from+999)); out = out.concat(d); if(d.length < 1000) break; from += 1000; } return out; };
      const [locais, saldos, vazias] = await Promise.all([all("estoque_locais","endereco"), all("estoque_saldos","local"), all("estoque_colmeia_vazia","sku")]);
      const movs = await estq(sb.from("estoque_movs").select("*").order("em", { ascending:false }).limit(300));
      return { locais, saldos, vazias, movs };
    },
    movsDe: sku => estq(sb.from("estoque_movs").select("*").eq("sku", String(sku)).order("em", { ascending:false }).limit(200)),
    criarLocais: rows => estq(sb.from("estoque_locais").insert(rows).select()),
    excluirLocal: e => estq(sb.from("estoque_locais").delete().eq("endereco", e)),
    mover: (sku, qtd, de, para, tipo, endereco, ref) => estq(sb.rpc("estoque_mover", { p_sku:String(sku), p_qtd:+qtd, p_de:de, p_para:para, p_tipo:tipo, p_endereco:endereco||null, p_ref:ref||null })),
    marcarVazia: (sku, endereco) => estq(sb.from("estoque_colmeia_vazia").upsert({ sku:String(sku), endereco:endereco||null, por:undefined, em:new Date().toISOString() })),
    tirarVazia: sku => estq(sb.from("estoque_colmeia_vazia").delete().eq("sku", String(sku))),
    watch(cb){
      const ch = sb.channel("estoque-" + uid());
      ["estoque_locais","estoque_saldos","estoque_movs","estoque_colmeia_vazia"].forEach(t => ch.on("postgres_changes", { event:"*", schema:"public", table:t }, p => cb(t, p)));
      ch.subscribe(st => { if(st === "SUBSCRIBED") cb("ligado", null); });
      return () => sb.removeChannel(ch);
    }
  };
  /* O Painel TV só roda na TV Box: no Windows não entra, não carrega nada e o app mostra o aviso */
  window.psTvBloq = /Windows/i.test(navigator.userAgent);
  if(window.psTvBloq && /^#tv(=|$)/.test(location.hash)){ window.claude = { use: async () => null }; return; }
  if(HV_TOKEN || RC_TOKEN || SR_KEY){ window.claude = { use: async () => null }; return; } // sem tela de login: só a conferência pelo link / o painel

  let session = null, profile = null, readyResolve;
  const ready = new Promise(r => readyResolve = r);
  /* Usuário sem e-mail: "joao.silva" vira joao.silva@usuarios.picking-serena.invalid (domínio que nunca recebe e-mail) */
  const USER_DOMAIN = "usuarios.picking-serena.invalid";
  const loginToEmail = l => { l = String(l||"").trim().toLowerCase(); if(l.includes("@")) return l;
    const slug = l.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9._-]+/g,".").replace(/^\.+|\.+$/g,""); return slug ? `${slug}@${USER_DOMAIN}` : ""; };
  const emailToLogin = e => String(e||"").replace("@"+USER_DOMAIN, "");

  const toErr = e => {
    const m = String(e?.message || e || "erro");
    const code = /fetch|network|Failed to fetch|timeout|timed out|abort|load failed/i.test(m) ? "unavailable" : "invalid_argument";
    return { code, message: m, pg: e?.code || "" };
  };
  const uid = () => Math.random().toString(36).slice(2);

  /* Regra de leitura do sistema: nunca baixar a tabela inteira de novo. Cada coleção carrega o necessário uma vez,
     o tempo real mantém atualizado e "Atualizar"/reconexão buscam só o que mudou desde a última consulta. */
  const refreshers = new Set();
  window.psRefresh = async () => { await Promise.all([...refreshers].map(f => f())); };
  /* erros técnicos capturados nos aparelhos (tabela app_errors; só o administrador lê) */
  window.psErrors = async (dias = 7) => { const since = new Date(Date.now() - dias * 864e5).toISOString();
    const { data, error } = await sb.from("app_errors").select("created_at,kind,message,source,url,user_agent,session_id").eq("app", "picking-serena").gte("created_at", since).order("created_at", { ascending: false }).limit(500);
    if(error) throw new Error(error.message); return data || []; };
  /* vídeos do painel do showroom (bucket público "showroom"; só o administrador envia ou apaga) */
  window.psStorage = {
    async upload(path, file){ const { error } = await sb.storage.from("showroom").upload(path, file, { contentType:file.type || "video/mp4", upsert:false, cacheControl:"86400" }); if(error) throw new Error(error.message || "Falha no envio"); return sb.storage.from("showroom").getPublicUrl(path).data.publicUrl; },
    async remove(path){ const { error } = await sb.storage.from("showroom").remove([path]); if(error) throw new Error(error.message || "Falha ao apagar"); }
  };
  /* Pedidos ao fornecedor informados pelo WhatsApp (tabela wa_pedidos, gravada pela função wa-compras) */
  window.psWa = {
    async list(){ const { data, error } = await sb.from("wa_pedidos").select("*").neq("status","rascunho").order("id", { ascending:false }).limit(300);
      if(error) throw new Error(error.message); return data || []; },
    async update(id, patch){ const { error } = await sb.from("wa_pedidos").update({ ...patch, updated_at:new Date().toISOString() }).eq("id", id); if(error) throw new Error(error.message); },
    async audio(path){ const { data, error } = await sb.storage.from("wa-audios").createSignedUrl(path, 600); if(error) throw new Error(error.message); return data.signedUrl; },
    subscribe(cb){ const ch = sb.channel("wa_pedidos").on("postgres_changes", { event:"*", schema:"public", table:"wa_pedidos" }, p => cb(p)).subscribe(); return () => sb.removeChannel(ch); }
  };
  async function fetchPages(build, size=1000){
    let out = [], from = 0;
    for(;;){
      const { data, error } = await build().range(from, from+size-1);
      if(error) throw error;
      out = out.concat(data);
      if(data.length < size) break;
      from += size;
    }
    return out;
  }
  const fetchAll = (t, cols="id,data,updated_at") => fetchPages(() => sb.from(t).select(cols).order("id"));
  const DOC_COLS = "id,data,updated_at";
  const isoOf = ms => new Date(ms).toISOString();
  const diaAtras = n => { const d = new Date(); d.setHours(0,0,0,0); return d.getTime() - n*864e5; };
  /* aparelho que só mostra o Painel TV: carrega apenas pedidos em operação e os de hoje */
  const soTv = () => /^#tv(=|$)/.test(location.hash) || profile?.role === "painel";

  /* ---------- cópia local de uma tabela: carga inicial + tempo real + só o que mudou ----------
     op.first()   : busca inicial (já filtrada)
     op.keep(id)  : ids que interessam (ex.: config)
     op.ids       : confere exclusões ao reconectar (só tabelas pequenas) */
  const FOLGA = 30e3; // relê 30 s para trás: uma gravação demorada pode confirmar depois de outra mais nova
  function tableStore(t, op={}){
    const rows = new Map(), ts = new Map(), subs = new Set();
    let loaded = false, last = 0, ch = null, deltaP = null, caiu = false, perdeu = false;
    const st = {
      rows, has: id => rows.has(id), get loaded(){ return loaded; },
      emit(){ if(!loaded) return; const snap = { docs: [...rows].map(([id,d]) => ({ id, exists:true, data:()=>d })) }; subs.forEach(s => s.cb(snap)); op.changed && op.changed(st); },
      /* grava o que veio do servidor; ignora versão mais velha e o que não mudou (não redesenha a tela) */
      put(list, consulta){
        let n = 0;
        (list||[]).forEach(r => {
          if(op.keep && !op.keep(r.id)) return;
          const u = Date.parse(r.updated_at) || 0; if(consulta && u > last) last = u;
          if(rows.has(r.id)){ if(u < (ts.get(r.id)||0)) return; ts.set(r.id, u); if(JSON.stringify(rows.get(r.id)) === JSON.stringify(r.data)) return; }
          ts.set(r.id, u); rows.set(r.id, r.data); n++;
        });
        return n;
      },
      drop(id){ ts.delete(id); return rows.delete(id); },
      tsOf: id => ts.get(id) || 0,
      /* só o que mudou desde a última consulta */
      delta(completo){
        if(!loaded) return st.load();
        if(deltaP) return deltaP;
        return deltaP = (async () => {
          const desde = isoOf(Math.max(0, last - FOLGA));
          let n = st.put(await fetchPages(() => { let q = sb.from(t).select(DOC_COLS).gte("updated_at", desde); if(op.filter) q = op.filter(q); return q.order("updated_at").order("id"); }), true);
          if(completo && op.ids){ const vivos = new Set((await fetchPages(() => sb.from(t).select("id").order("id"))).map(r => r.id)); [...rows.keys()].forEach(id => { if(!vivos.has(id) && st.drop(id)) n++; }); }
          if(op.prune) n += op.prune(st);
          if(n) st.emit();
        })().finally(() => { deltaP = null; });
      },
      async load(){ const l = await (op.first ? op.first(st) : fetchAll(t)); st.put(l, true); loaded = true; st.emit(); if(perdeu){ perdeu = false; st.delta().catch(()=>{}); } },
      listen(){
        let antes = false; // a primeira confirmação é a abertura; as próximas são reconexões
        ch = sb.channel(`rt-${t}-${uid()}`)
          .on("postgres_changes", { event:"*", schema:"public", table:t }, p => {
            if(p.eventType === "DELETE"){ if(st.drop(p.old.id)) st.emit(); return; }
            if(st.put([p.new])) st.emit();
          }).subscribe(status => {
            if(status === "SUBSCRIBED"){ if(loaded) st.delta(antes || caiu).catch(()=>{}); else perdeu = true; /* mudou algo durante a carga inicial? confere no fim dela */ antes = true; caiu = false; }
            else if(status === "CHANNEL_ERROR" || status === "TIMED_OUT") caiu = true;
          });
      },
      async refresh(){ if(ch && ch.state !== "joined" && ch.state !== "joining"){ sb.removeChannel(ch); st.listen(); } await st.delta(true); },
      sub(cb, onErr){
        const s = { cb, onErr }; subs.add(s);
        if(subs.size === 1 && !ch){ st.listen(); refreshers.add(st.refresh); st.load().catch(e => { const x = toErr(e); subs.forEach(z => z.onErr && z.onErr(x)); st.retry(); }); }
        else if(loaded) st.emit();
        return () => { subs.delete(s); if(!subs.size){ refreshers.delete(st.refresh); sb.removeChannel(ch); ch = null; } };
      },
      /* abriu sem conexão: tenta de novo sozinho, cada vez mais espaçado */
      retry(n=0){ setTimeout(() => { if(loaded || !subs.size) return; st.load().catch(() => st.retry(n+1)); }, Math.min(60e3, 5e3 * 2**n)); }
    };
    return st;
  }
  const stores = {};
  const store = t => stores[t] ||= tableStore(t,
    t === "orders" ? ORDERS_OP :
    t === "products" ? PRODUCTS_OP :
    t === "config" ? { keep: id => CFG_IDS.has(id), first: () => fetchPages(() => sb.from("config").select(DOC_COLS).in("id", [...CFG_IDS]).order("id")), filter: q => q.in("id", [...CFG_IDS]) } :
    { ids: true });
  /* voltou a internet ou a tela ficou escondida por mais de 1 min: busca só o que mudou */
  let escondidaEm = 0;
  const reconecta = () => { if(Object.keys(stores).length) window.psRefresh().catch(()=>{}); };
  addEventListener("online", reconecta);
  document.addEventListener("visibilitychange", () => { if(document.hidden) escondidaEm = Date.now(); else if(escondidaEm && Date.now()-escondidaEm > 60e3){ escondidaEm = 0; reconecta(); } });

  /* ---------- config: só os documentos que o app usa, numa leitura só ---------- */
  const CFG_IDS = new Set(["picking","magazord_sync","showroom","transportadoras","mesas"]);

  /* ---------- produtos: o cadastro fica guardado no aparelho; ao abrir, vem só o que mudou ---------- */
  const PKEY = "ps-produtos-v1"; let pSaveT = null;
  const PRODUCTS_OP = {
    async first(st){
      let g = null; try{ g = JSON.parse(localStorage.getItem(PKEY) || "null"); }catch(e){}
      if(g && Array.isArray(g.rows) && g.rows.length){
        const novos = await fetchPages(() => sb.from("products").select(DOC_COLS).gte("updated_at", isoOf(g.last - FOLGA)).order("updated_at").order("id"));
        const { count, error } = await sb.from("products").select("id", { count:"exact", head:true }); if(error) throw error;
        const m = new Map(g.rows.map(r => [r.id, r])); novos.forEach(r => m.set(r.id, r));
        if(m.size === count) return [...m.values()];
      }
      return fetchAll("products"); // primeira vez neste aparelho (ou produto apagado do cadastro)
    },
    changed(st){ clearTimeout(pSaveT); pSaveT = setTimeout(() => { try{ let last = 0; const rows = [...st.rows].map(([id,data]) => { const u = st.tsOf(id); if(u > last) last = u; return { id, data, updated_at: u ? isoOf(u) : null }; }); if(rows.length) localStorage.setItem(PKEY, JSON.stringify({ last, rows })); }catch(e){ try{ localStorage.removeItem(PKEY); }catch(x){} } }, 3000); }
  };

  /* ---------- pedidos: abre com o que está em operação + os recentes; os antigos vêm quando alguém precisa ---------- */
  const DIAS = 7; // pedidos finalizados carregados ao abrir (o Painel TV carrega só os de hoje)
  const FINAIS = ["pronto_envio","enviado","excluido"];
  /* "pronto_envio" que ainda tem algo pendente: na colmeia, com bandeja/mesa, 2º envio por sair, ajuste ou mudança na Magazord */
  const PRONTO_PEND = "data->>colmeia.like.CM*,data->>trayStatus.in.(separando,lavagem,mesa),and(data->>mode.eq.parcial,data->>remessa.neq.2),data->adj->>status.eq.pendente,data->adjCompras->>ok.eq.false,data->>mzCancelado.eq.true,data->>mzMudou.eq.true";
  const aberto = d => !FINAIS.includes(d?.status) || (d.status === "pronto_envio" && (/^CM/.test(d.colmeia||"") || ["separando","lavagem","mesa"].includes(d.trayStatus)));
  const antigos = new Set(), pedidos = new Set(); // antigos: vieram do histórico (não são novidade); pedidos: ids já procurados
  let cover = null, fim = false; // cover: até onde o histórico já foi carregado {t, id}
  const q$ = v => '"' + String(v).replace(/["\\]/g, "") + '"';
  const ligados = d => [d.remDe, d.envio1De, d.envio1?.id, d.juntar?.oid, ...(d.rems||[]).map(r => r.id)].filter(Boolean);
  const ORDERS_OP = {
    async first(st){
      const ini = isoOf(diaAtras(soTv() ? 0 : DIAS)), o = () => sb.from("orders").select(DOC_COLS);
      const partes = await Promise.all([
        fetchPages(() => o().not("data->>status", "in", "(" + FINAIS.join(",") + ")").order("id")),
        fetchPages(() => o().eq("data->>status", "pronto_envio").or(PRONTO_PEND).order("id")),
        fetchPages(() => o().gte("updated_at", ini).order("updated_at").order("id"))
      ]);
      cover = { t: ini, id: "" }; fim = false;
      return partes.flat();
    },
    /* pré-vendas ligadas (remessa, 1º envio, juntar) de pedidos em operação: busca as que faltam */
    changed(st){ if(soTv()) return; clearTimeout(st._lig); st._lig = setTimeout(() => { const f = []; st.rows.forEach(d => { if(aberto(d)) ligados(d).forEach(id => { if(!st.has(id)) f.push(id); }); }); if(f.length) psOrders.ids(f).catch(()=>{}); }, 300); },
    prune(st){ if(!soTv()) return 0; const ini = diaAtras(0); let n = 0; st.rows.forEach((d, id) => { if(!aberto(d) && st.tsOf(id) < ini && st.drop(id)) n++; }); return n; } // TV ligada há dias: solta os de ontem
  };
  const junta = list => { const st = store("orders"); list.forEach(r => { if(!st.has(r.id)) antigos.add(r.id); }); const n = st.put(list); if(n) st.emit(); return n; };
  let sinceP = null;
  const psOrders = window.psOrders = {
    antigo: id => antigos.has(id),
    get desde(){ return cover ? Date.parse(cover.t) : 0; },
    get fim(){ return fim; },
    /* só os que ainda não estão no aparelho */
    async ids(list){
      const st = store("orders"), f = [...new Set(list)].filter(id => id && !st.has(id) && !pedidos.has(id)); if(!f.length) return 0;
      f.forEach(id => pedidos.add(id)); let out = [];
      try{ for(let i=0;i<f.length;i+=100){ const { data, error } = await sb.from("orders").select(DOC_COLS).in("id", f.slice(i,i+100)); if(error) throw error; out = out.concat(data); } }
      finally{ f.forEach(id => pedidos.delete(id)); }
      const ok = new Set(out.map(r => r.id)); f.forEach(id => { if(!ok.has(id)) pedidos.add(id); }); setTimeout(() => f.forEach(id => pedidos.delete(id)), 60e3); // não existe: não procura de novo por 1 min
      return junta(out);
    },
    /* todas as versões de uma pré-venda (PV-123, PV-123-2, CD-123...) antes de cadastrar o mesmo número */
    async num(n){
      n = String(n||"").trim(); if(!/^[\w./-]{1,40}$/.test(n)) return 0;
      const { data, error } = await sb.from("orders").select(DOC_COLS).or(`id.in.(${q$("PV-"+n)},${q$("CD-"+n)}),id.like.${q$("PV-"+n+"-*")},id.like.${q$("CD-"+n+"-*")}`).limit(120);
      if(error) throw error; return junta(data);
    },
    /* relatórios: garante o período pedido (tudo o que foi alterado desde então) */
    async since(ms){
      if(sinceP) await sinceP.catch(()=>{});
      if(!cover || fim || ms >= Date.parse(cover.t)) return 0;
      return sinceP = (async () => { const ini = isoOf(ms), ate = cover.t;
        const l = await fetchPages(() => sb.from("orders").select(DOC_COLS).gte("updated_at", ini).lte("updated_at", ate).order("updated_at").order("id"));
        cover = { t: ini, id: "" }; return junta(l); })().finally(() => { sinceP = null; });
    },
    /* histórico: próximos 100 mais antigos */
    async older(){
      if(sinceP) await sinceP.catch(()=>{}); if(!cover || fim) return 0;
      const { data, error } = await sb.from("orders").select(DOC_COLS).or(`updated_at.lt.${q$(cover.t)},and(updated_at.eq.${q$(cover.t)},id.gt.${q$(cover.id)})`).order("updated_at", { ascending:false }).order("id").limit(100);
      if(error) throw error; if(data.length < 100) fim = true;
      if(data.length) cover = { t: data[data.length-1].updated_at, id: data[data.length-1].id };
      return junta(data);
    },
    /* busca por número ou cliente em todo o histórico (vogais valem com ou sem acento) */
    async search(q){
      const w = String(q||"").replace(/[^\p{L}\p{N} .-]/gu, " ").trim().split(/\s+/).filter(Boolean).join(" "); if(w.length < 3) return 0;
      const pad = q$("*" + w.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[aeiouc]/gi, "_").replace(/ /g, "*") + "*"), num = q$("*" + w + "*");
      const { data, error } = await sb.from("orders").select(DOC_COLS).or(`data->>num.ilike.${num},data->>mzNum.ilike.${num},data->>codigoMarketplace.ilike.${num},data->>client.ilike.${pad}`).order("updated_at", { ascending:false }).limit(60);
      if(error) throw error; return junta(data);
    },
    /* Compras: últimas encomendas que chegaram */
    async arrived(){
      const { data, error } = await sb.from("orders").select(DOC_COLS).not("data->>arrivedAt", "is", null).order("data->>arrivedAt", { ascending:false }).limit(60);
      if(error) throw error; return junta(data);
    }
  };
  /* Painel TV: confere só os pedidos alterados (o Wi-Fi da TV pode derrubar o tempo real sem avisar) */
  window.psCatchUp = () => store("orders").refresh();

  /* ---------- coleções de documentos ---------- */
  function docCollection(t){ return { onSnapshot: (cb, onErr) => store(t).sub(cb, onErr), doc: id => docRef(t, id) }; }
  function docRef(t, id){
    return {
      async set(d){
        const linha = { id, data:d, updated_at:new Date().toISOString() };
        /* pedido que este aparelho não conhece: só cria. Se já existir um com este número no histórico, não grava por cima */
        if(t === "orders" && !store(t).has(id)){
          const { error } = await sb.from(t).insert(linha);
          if(!error){ const st = store(t); if(!st.has(id)){ st.rows.set(id, JSON.parse(JSON.stringify(d))); } return; }
          if(error.code === "23505"){ await psOrders.ids([id]).catch(()=>{}); store(t).emit(); throw { code:"exists", message:`O pedido ${id} já existe` }; }
          throw toErr(error);
        }
        const { error } = await sb.from(t).upsert(linha); if(error) throw toErr(error);
      },
      async update(p){ // sem resposta em 20 s (Wi-Fi fraco): desiste desta tentativa; quem chamou tenta de novo
        let q = sb.rpc("merge_doc", { t, doc_id:id, patch:p }); if(window.AbortSignal?.timeout) q = q.abortSignal(AbortSignal.timeout(20e3));
        const { error } = await q; if(error) throw toErr(error); },
      /* como o documento está agora no servidor (null = não existe ou sem acesso); atualiza também a cópia do aparelho */
      async get(){
        if(!session) throw { code:"unavailable", message:"sem login" };
        let q = sb.from(t).select(DOC_COLS).eq("id", id); if(window.AbortSignal?.timeout) q = q.abortSignal(AbortSignal.timeout(20e3));
        const { data, error } = await q.maybeSingle(); if(error) throw toErr(error); if(!data) return null;
        return { data: data.data, usar(){ const st = store(t); st.rows.set(id, JSON.parse(JSON.stringify(data.data))); st.emit(); } };
      },
      async delete(){ const { error } = await sb.from(t).delete().eq("id", id); if(error) throw toErr(error); },
      onSnapshot(cb, onErr){
        let last; // só avisa quando ESTE documento muda (e não quando outro da mesma tabela muda, como o status da integração a cada 2 min)
        return docCollection(t).onSnapshot(s => {
          const d = s.docs.find(x => x.id === id), j = d ? JSON.stringify(d.data()) : "∅";
          if(j === last) return; last = j;
          cb(d ? { id, exists:true, data:d.data } : { id, exists:false, data:()=>undefined });
        }, onErr);
      }
    };
  }

  /* ---------- "users" = perfis com nível de acesso ---------- */
  function usersCollection(){
    return {
      onSnapshot(cb, onErr){
        const rows = new Map(); let loaded = false;
        const put = r => { if(r.role) rows.set(r.id, { role:r.role, roles: Array.isArray(r.roles) && r.roles.length ? r.roles : [r.role], active:r.active, addedAt: Date.parse(r.created_at)||0, login: emailToLogin(r.email), ecommerce: !!r.ecommerce, consultiva: !!r.consultiva, sim: !!r.sim, hivemove: !!r.hivemove, alertas: !!r.alertas }); else rows.delete(r.id); };
        const emit = () => { if(loaded) cb({ docs: [...rows].map(([id,d]) => ({ id, exists:true, data:()=>d })) }); };
        const ch = sb.channel(`rt-profiles-${uid()}`)
          .on("postgres_changes", { event:"*", schema:"public", table:"profiles" }, p => {
            if(p.eventType === "DELETE") rows.delete(p.old.id); else put(p.new);
            if(p.new?.id === session?.user?.id) profile = { ...profile, ...p.new };
            emit();
          }).subscribe();
        fetchAll("profiles", "id,role,roles,active,created_at,email,ecommerce,consultiva,sim,hivemove,alertas").then(d => { d.forEach(put); loaded = true; emit(); })
          .catch(e => onErr && onErr(toErr(e)));
        return () => sb.removeChannel(ch);
      },
      doc(id){
        const upd = async p => {
          const patch = {}; if("role" in p) patch.role = p.role; if("roles" in p) patch.roles = p.roles; if("active" in p) patch.active = p.active; if("ecommerce" in p) patch.ecommerce = !!p.ecommerce; if("consultiva" in p) patch.consultiva = !!p.consultiva; if("sim" in p) patch.sim = !!p.sim; if("hivemove" in p) patch.hivemove = !!p.hivemove; if("alertas" in p) patch.alertas = !!p.alertas;
          const { error } = await sb.from("profiles").update(patch).eq("id", id); if(error) throw toErr(error);
        };
        return { set: upd, update: upd, async delete(){ const { error } = await sb.from("profiles").update({ role:null, roles:[] }).eq("id", id); if(error) throw toErr(error); } };
      }
    };
  }

  const db = {
    collection(name){ return name === "users" ? usersCollection() : docCollection(name); },
    doc(path){ const [t, id] = String(path).split("/"); return docRef(t, id); }
  };

  /* ---------- usuário logado ---------- */
  const COLORS = ["#2A5BC8","#1D845A","#B5651D","#8E44AD","#C0392B","#16A085","#7A5300","#34495E"];
  const colorOf = id => COLORS[[...String(id)].reduce((a,c)=>a + c.charCodeAt(0), 0) % COLORS.length];
  const initials = n => String(n||"?").trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase() || "?";
  const avatar = (n, c) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="${c}"/><text x="32" y="41" font-family="Arial" font-size="26" font-weight="700" fill="#fff" text-anchor="middle">${initials(n).replace(/[<&>]/g,"")}</text></svg>`);
  const toProfile = (r, myId) => ({ id:r.id, name:r.name || r.email || "", email:r.email || null, avatarUrl:avatar(r.name||r.email, colorOf(r.id)), color:colorOf(r.id), isMe:r.id===myId, guest:false });

  const user = {
    async isOwner(){ return profile?.role === "admin"; },
    async canEdit(){ return profile?.role === "admin"; },
    async can(){ return null; },
    async id(){ return session?.user?.id || null; },
    async me(){
      const id = session?.user?.id || null, name = profile?.name || session?.user?.email || "";
      return { id, name, email:session?.user?.email || null, avatarUrl:avatar(name, colorOf(id)), color:colorOf(id), isOwner: profile?.role === "admin", soTv: soTv(), role: profile?.role || "", canEdit: profile?.role === "admin" };
    },
    async profiles(ids){
      const list = [...new Set([].concat(ids))]; const out = {};
      list.forEach(i => out[i] = { id:i, name:"", email:null, avatarUrl:avatar("?", colorOf(i)), color:colorOf(i), isMe:i===session?.user?.id, guest:false });
      if(!list.length) return out;
      const { data } = await sb.from("profiles").select("id,name,email").in("id", list);
      (data||[]).forEach(r => out[r.id] = toProfile(r, session?.user?.id));
      return out;
    },
    async search(q){
      q = String(q||"").trim();
      let req = sb.from("profiles").select("id,name,email").order("name").limit(8);
      if(q) req = req.or(`name.ilike.%${q.replace(/[%,()]/g,"")}%,email.ilike.%${q.replace(/[%,()]/g,"")}%`);
      const { data } = await req;
      return (data||[]).map(r => toProfile(r, session?.user?.id));
    }
  };

  /* ---------- downloads (PDF de etiquetas, modelo CSV) ---------- */
  const downloads = {
    async save({ filename, data }){
      const blob = data instanceof Blob ? data : new Blob([data], { type: /\.pdf$/i.test(filename) ? "application/pdf" : /\.csv$/i.test(filename) ? "text/csv;charset=utf-8" : "application/octet-stream" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { saved:true };
    }
  };

  window.claude = {
    async use(name){
      await ready;
      if(name === "db") return db;
      if(name === "user") return user;
      if(name === "downloads") return downloads;
      return null;
    }
  };
  window.psLogout = async () => { await sb.auth.signOut(); location.reload(); };

  /* ---------- tela de login ---------- */
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  async function loadProfile(){
    let data = null;
    for(let i = 0; i < 3 && !data; i++){
      try{ ({ data } = await withTimeout(sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle(), 8000)); }
      catch(e){ await new Promise(r => setTimeout(r, 1000)); }
    }
    profile = data || { id:session.user.id, email:session.user.email, role:null };
  }
  function loginHTML(mode, msg, err){
    const t = { login:"Entrar", signup:"Criar conta", reset:"Recuperar senha", newpass:"Definir nova senha" }[mode];
    return `<div class="lg-card">
      <div class="lg-brand">Picking <span>Serena</span></div>
      <h1>${t}</h1>
      ${msg ? `<div class="lg-ok">${msg}</div>` : ""}${err ? `<div class="lg-err">${err}</div>` : ""}
      <form id="lgForm" autocomplete="on">
        ${mode==="signup" ? `<label>Nome<input id="lgName" required autocomplete="name"></label>` : ""}
        ${mode==="login" ? `<label>E-mail ou usuário<input id="lgEmail" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>`
          : mode!=="newpass" ? `<label>E-mail<input id="lgEmail" type="email" required autocomplete="email" inputmode="email"></label>` : ""}
        ${mode!=="reset" ? `<label>Senha<input id="lgPass" type="password" required minlength="6" autocomplete="${mode==="login"?"current-password":"new-password"}"></label>` : ""}
        <button class="lg-btn" type="submit">${t}</button>
      </form>
      <div class="lg-links">
        ${mode==="login" ? `<button data-m="signup">Criar conta</button><button data-m="reset">Esqueci minha senha</button>` : `<button data-m="login">Voltar para o login</button>`}
      </div>
      ${mode==="signup" ? `<p class="lg-hint">Depois de criar a conta, o administrador libera o seu nível de acesso. Também é possível o administrador criar a conta direto em Usuários.</p>` : ""}
    </div>`;
  }
  function showLogin(mode="login", msg="", err=""){
    let ov = document.getElementById("lgOverlay");
    if(!ov){ ov = document.createElement("div"); ov.id = "lgOverlay"; document.body.appendChild(ov); }
    ov.innerHTML = loginHTML(mode, msg, err);
    ov.querySelectorAll("[data-m]").forEach(b => b.onclick = () => showLogin(b.dataset.m));
    const f = ov.querySelector("#lgForm"), btn = f.querySelector("button");
    f.onsubmit = async e => {
      e.preventDefault(); btn.disabled = true; btn.textContent = "Aguarde…";
      const email = ov.querySelector("#lgEmail")?.value.trim(), pass = ov.querySelector("#lgPass")?.value, name = ov.querySelector("#lgName")?.value.trim();
      try{
        if(mode === "login"){
          const { error } = await sb.auth.signInWithPassword({ email: loginToEmail(email), password:pass });
          if(error) throw error;
        } else if(mode === "signup"){
          const { data, error } = await sb.auth.signUp({ email, password:pass, options:{ data:{ name }, emailRedirectTo: location.origin } });
          if(error) throw error;
          if(!data.session) return showLogin("login", "Conta criada. Confirme o e-mail que enviamos e depois entre.");
        } else if(mode === "reset"){
          if(!email.includes("@")) throw new Error("Quem entra com usuário (sem e-mail) pede uma nova senha ao administrador.");
          const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
          if(error) throw error;
          return showLogin("login", "Enviamos um link para redefinir a senha no seu e-mail.");
        } else if(mode === "newpass"){
          const { error } = await sb.auth.updateUser({ password:pass });
          if(error) throw error;
          return showLogin("login", "Senha alterada. Entre com a nova senha.");
        }
      }catch(ex){
        const m = String(ex?.message||ex);
        const pt = /Invalid login/i.test(m) ? "E-mail ou senha incorretos." : /Email not confirmed/i.test(m) ? "Confirme o seu e-mail antes de entrar (veja a caixa de entrada)." : /already registered/i.test(m) ? "Este e-mail já tem conta. Use Entrar." : /rate limit/i.test(m) ? "O sistema atingiu o limite de e-mails por hora. Peça ao administrador para criar a sua conta em Usuários → Criar usuário (não precisa de e-mail)." : /Password should/i.test(m) ? "A senha precisa ter pelo menos 6 caracteres." : m;
        showLogin(mode, "", pt);
      }
    };
    setTimeout(() => ov.querySelector("input")?.focus(), 50);
  }
  function hideLogin(){ document.getElementById("lgOverlay")?.remove(); }

  /* Início único: mesmo que o Supabase avise várias vezes (abrir, voltar ao app,
     renovar o acesso), o sistema só inicia uma vez e nunca fica esperando. */
  let starting = null, recovering = /type=recovery/.test(location.hash);
  const whenDom = fn => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn) : fn();
  function start(s){
    if(starting){ if(session && s && s.user.id !== session.user.id) location.reload(); else session = s || session; return starting; }
    session = s;
    starting = (async () => { await loadProfile(); whenDom(hideLogin); readyResolve(); })();
    return starting;
  }
  /* TV Box: com a chave do link, troca a chave por uma sessão da conta do painel (fica salva e se renova sozinha) */
  let tvTentou = false;
  async function tvEntrar(){
    tvTentou = true;
    try{
      const r = await fetch(cfg.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/tv-login", { method:"POST",
        headers:{ "content-type":"application/json", apikey: cfg.SUPABASE_ANON_KEY }, body: JSON.stringify({ key: TV_KEY }) });
      const j = await r.json().catch(() => ({}));
      if(!r.ok || !j.token_hash) throw new Error(j.error || "Não consegui entrar no painel.");
      const { error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: "magiclink" });
      if(error) throw error;
    }catch(e){
      whenDom(() => showLogin("login", "", String(e?.message || e)));
      setTimeout(() => location.reload(), 60000); // sem internet ou servidor fora: tenta de novo sozinho
    }
  }
  sb.auth.onAuthStateChange((ev, s) => {
    /* nada de esperar o Supabase aqui dentro (evita a trava): agenda para depois */
    setTimeout(() => {
      if(TV_KEY && !tvTentou && ev === "INITIAL_SESSION" && (!s || s.user?.email !== TV_EMAIL)){ tvEntrar(); return; }
      if(ev === "PASSWORD_RECOVERY"){ recovering = true; session = s; whenDom(() => showLogin("newpass")); return; }
      if(ev === "SIGNED_OUT"){ if(starting) location.reload(); else whenDom(() => showLogin()); return; }
      if(recovering) return;
      if(s) start(s);
      else if(ev === "INITIAL_SESSION") whenDom(() => showLogin());
    }, 0);
  });

  /* Rede de segurança: se em 20 s nada carregou, oferece tentar de novo ou sair. */
  setTimeout(() => {
    const w = document.querySelector(".done .want");
    if(document.getElementById("lgOverlay") || !w || !/Carregando/.test(w.textContent)) return;
    {
      document.body.insertAdjacentHTML("beforeend", `<div id="psStuck" style="position:fixed;left:16px;right:16px;bottom:24px;z-index:99999;background:#1b2330;color:#e8edf3;border:1px solid #33404f;border-radius:12px;padding:14px 16px;font:14px system-ui;box-shadow:0 8px 24px rgba(0,0,0,.4)">
        Está demorando para carregar. Verifique a internet.
        <div style="display:flex;gap:8px;margin-top:10px"><button onclick="location.reload()" style="flex:1;padding:10px;border-radius:8px;border:0;background:#2f6fed;color:#fff;font-weight:600">Tentar de novo</button><button onclick="psLogout()" style="flex:1;padding:10px;border-radius:8px;border:1px solid #33404f;background:transparent;color:#e8edf3">Sair</button></div></div>`);
    }
  }, 20000);

  /* ---------- Notificações push (novo pedido para separar) ---------- */
  const FN = cfg.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/push";
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const swReady = "serviceWorker" in navigator ? navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
  const b64ToBytes = s => { const p = "=".repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  let pushState = !pushSupported ? (isIOS && !standalone ? "ios-install" : "unsupported") : Notification.permission === "denied" ? "denied" : "checking";
  const setState = s => { pushState = s; window.dispatchEvent(new Event("pspush")); };

  async function saveSub(sub){
    const j = sub.toJSON();
    const { error } = await sb.from("push_subscriptions").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: session.user.id, ua: navigator.userAgent.slice(0, 200) }, { onConflict: "endpoint" });
    if(error) throw error;
  }
  async function refreshPush(){
    if(!pushSupported || !session) return;
    if(Notification.permission === "denied") return setState("denied");
    const reg = await swReady; if(!reg) return setState("unsupported");
    const sub = await reg.pushManager.getSubscription();
    if(sub && Notification.permission === "granted"){ try{ await saveSub(sub); }catch(e){} return setState("on"); }
    setState("off");
  }
  ready.then(() => refreshPush());

  window.psPush = {
    get state(){ return pushState; },
    isIOS,
    async enable(){
      if(!pushSupported) return pushState;
      const perm = await Notification.requestPermission();
      if(perm !== "granted"){ setState(perm === "denied" ? "denied" : "off"); return pushState; }
      const reg = await swReady; if(!reg){ setState("unsupported"); return pushState; }
      const { publicKey } = await (await fetch(FN)).json();
      let sub = await reg.pushManager.getSubscription();
      if(sub && sub.options?.applicationServerKey){ // inscrição antiga com outra chave: refaz
        const cur = new Uint8Array(sub.options.applicationServerKey), want = b64ToBytes(publicKey);
        if(cur.length !== want.length || cur.some((v, i) => v !== want[i])){ await sub.unsubscribe(); sub = null; }
      }
      if(!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      await saveSub(sub);
      setState("on");
      return pushState;
    },
    async disable(){
      const reg = await swReady, sub = reg && await reg.pushManager.getSubscription();
      if(sub){ await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
      setState("off"); return pushState;
    },
    async test(){
      const { data } = await sb.auth.getSession();
      const r = await fetch(FN, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") }, body: JSON.stringify({ action: "test" }) });
      return r.json();
    }
  };
  /* Administrador: criar usuários e trocar senhas sem e-mail */
  const callFn = async (fn, body) => {
    const { data } = await sb.auth.getSession();
    const r = await fetch(cfg.SUPABASE_URL.replace(/\/$/,"") + "/functions/v1/" + fn, { method:"POST",
      headers:{ "Content-Type":"application/json", Authorization:"Bearer " + (data.session?.access_token || "") }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error:"Falha de conexão" }));
    if(!r.ok || j.error) throw new Error(j.error || "Falha");
    return j;
  };
  window.psMagazord = body => callFn("magazord", body);
  /* relatório das encomendas do dia pelo WhatsApp (função wa-relatorio) */
  window.psWaRel = {
    previa: () => callFn("wa-relatorio", { action:"previa" }),
    enviar: numero => callFn("wa-relatorio", { action:"enviar", numero }),
    async ultimoAuto(){ const { data, error } = await sb.from("wa_relatorio_envios").select("status,erro,ate,tentativas,updated_at").eq("tipo","auto").order("ate",{ ascending:false }).limit(1).maybeSingle(); if(error) throw new Error(error.message); return data; }
  };
  /* Lucas, o assistente: a chave da API fica no servidor */
  window.psLucas = {
    status: () => callFn("lucas", { action:"status" }),
    config: b => callFn("lucas", { action:"config", ...b }),
    chat: (messages, context, thread) => callFn("lucas", { action:"chat", messages, context, thread }),
    threads: () => callFn("lucas", { action:"threads" }),
    thread: id => callFn("lucas", { action:"thread", id }),
    features: () => callFn("lucas", { action:"features" }),
    featureDone: (id, done) => callFn("lucas", { action:"feature_done", id, done })
  };
  const adminFn = async body => {
    const { data } = await sb.auth.getSession();
    const r = await fetch(cfg.SUPABASE_URL.replace(/\/$/,"") + "/functions/v1/admin-users", { method:"POST",
      headers:{ "Content-Type":"application/json", Authorization:"Bearer " + (data.session?.access_token || "") }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error:"Falha de conexão" }));
    if(!r.ok || j.error) throw new Error(j.error || "Falha");
    return j;
  };
  window.psAdmin = {
    createUser: ({ name, login, password, role, consultiva, ecommerce }) => adminFn({ action:"create", name, login, password, role, consultiva, ecommerce }),
    setPassword: (id, password) => adminFn({ action:"password", id, password })
  };

  /* Toque na notificação com o app aberto: vai para a Separação */
  if("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => {
    if(e.data?.type === "ps-open") window.dispatchEvent(new CustomEvent("psopen", { detail: e.data.url }));
  });
})();
