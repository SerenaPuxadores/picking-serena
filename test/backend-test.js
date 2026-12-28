/* =====================================================================
   Picking Serena · AMBIENTE DE TESTE (homologação)
   Substitui js/backend.js na versão de teste publicada como artefato.
   Mesma forma do backend real (use de "db", "user" e "downloads"),
   mas os dados ficam só neste navegador, com pedidos de exemplo.
   Nada aqui fala com o Supabase nem com a Magazord.
   ===================================================================== */
document.documentElement.classList.add("ps-test"); // no teste os botões "Simular leitura (demo)" continuam visíveis

(function(){
  const REAL = window.PS_REAL || null; // teste com o cadastro de verdade (não fica no repositório)
  const KEY = "ps-test-db-v15" + (REAL?"-real1":""), UKEY = "ps-test-user";
  const mem = {};
  const ls = {
    get(k){ try{ return localStorage.getItem(k); }catch(e){ return mem[k] ?? null; } },
    set(k,v){ try{ localStorage.setItem(k,v); }catch(e){ mem[k]=v; } },
    del(k){ try{ localStorage.removeItem(k); }catch(e){} delete mem[k]; }
  };
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = Date.now(), M = 60e3;

  /* ---------- dados de exemplo ---------- */
  const USERS0 = {
    "u-admin":  { name:"Admin Teste",      role:"admin",     active:true, ecommerce:true,  consultiva:true,  login:"admin" },
    "u-sep":    { name:"Separador Teste",  role:"separador", active:true, ecommerce:true,  consultiva:true,  login:"separador" },
    "u-sep2":   { name:"Separador Consultiva", role:"separador", active:true, ecommerce:false, consultiva:true, login:"separador2" },
    "u-com":    { name:"Comercial Teste",  role:"comercial", active:true, ecommerce:false, consultiva:true,  login:"comercial" },
    "u-cp":     { name:"Compras Teste",    role:"compras",   active:true, ecommerce:false, consultiva:false, login:"compras" },
    "u-est":    { name:"Estoque Teste",    role:"estoque",   active:true, ecommerce:false, consultiva:false, login:"estoque" },
    "u-tv":     { name:"Painel TV",        role:"painel",    active:true, ecommerce:false, consultiva:false, login:"tv" }
  };
  function seed(){
    const P = [
      ["13088","PUXADOR ANIELA 128MM NIQUEL","7908204701309"],
      ["12045","PUXADOR BELLA 96MM PRETO FOSCO","7908204712046"],
      ["14410","PUXADOR CONCHA 64MM INOX","7908204744108"],
      ["15002","PUXADOR PERFIL 2M ALUMINIO","7908204750024"],
      ["16120","PUXADOR ZEN 160MM DOURADO","7908204761204"],
      ["17333","PUXADOR ARCO 128MM ROSE","7908204773337"]
    ];
    // endereços de exemplo, para o mapa do estoque aparecer na separação
    const LOCS = {"13088":"R1-LA-BIN-2.B","12045":"R1-LB-BIN-3.D","14410":"R2-LA-GAV-1.C","15002":"R2-LB-COL-4.A","16120":"R3-LA-BIN-1.E","17333":"R3-LB-BIN-4.F"};
    const products = {}; P.forEach(([code,name,ean])=>products[code]={code,name,ean,loc:LOCS[code]||""});
    const it = (code,qty,enc=0)=>{ const p=products[code]; return {code, name:p.name, ean:p.ean, un:"PC", qty, price:12.5, loc:"", qtyEnc:enc, eta: enc?new Date(now+5*864e5).toISOString().slice(0,10):""}; };
    const base = { v2:true, remessa:1, date:"23/10/2026", time:"09:00", seller:"EVELIN", city:"PORTO BELO - SC", total:350 };
    const orders = [
      {...base, id:"PV-90001", num:"90001", client:"MARCENARIA PINHEIRO (EXEMPLO)", clientCode:"101", obs:"VEM RETIRAR", mode:"total", status:"aguardando", canal:"consultiva", retira:true, naLoja:true, transportadora:"", createdAt:now-12*M, items:[it("13088",4), it("12045",2)]},
      {...base, id:"PV-90002", num:"90002", client:"MÓVEIS SILVA (EXEMPLO)", clientCode:"102", obs:"RETIRA AMANHÃ", mode:"total", status:"aguardando", canal:"consultiva", retira:true, transportadora:"", createdAt:now-40*M, items:[it("14410",6)]},
      {...base, id:"PV-90003", num:"90003", client:"PLANEJADOS SOUZA (EXEMPLO)", clientCode:"103", obs:"AZUL CARGO - DE 5 À 6 DIAS ÚTEIS", mode:"total", status:"aguardando", canal:"consultiva", transportadora:"Azul Cargo", createdAt:now-95*M, items:[it("15002",2), it("16120",3), it("17333",1)]},
      {...base, id:"PV-90004", num:"90004", client:"ARQUITETURA LIMA (EXEMPLO)", clientCode:"104", obs:"DAYTONA EXPRESS - DE 2 À 3 DIAS ÚTEIS", mode:"parcial", status:"aguardando", canal:"consultiva", transportadora:"Daytona Express", createdAt:now-60*M, items:[it("13088",10,4), it("12045",5)]},
      {...base, id:"PV-90005", num:"90005", client:"CASA & CIA (EXEMPLO)", clientCode:"105", obs:"ENVIO DISK TENHA", mode:"aguarda", status:"na_colmeia", canal:"consultiva", transportadora:"Disk Tenha", colmeia:"CM-A1", createdAt:now-26*60*M, startedAt:now-25*60*M, pickedAt:now-25*60*M+6*M, storedAt:now-25*60*M+9*M, items:[it("16120",2), it("17333",6,6)], res:[{status:"ok",got:2},{status:"ok",got:0}]},
      {...base, id:"PV-90006", num:"90006", client:"MARMORARIA ROCHA (EXEMPLO)", clientCode:"106", obs:"AZUL CARGO - DE 10 À 11 DIAS ÚTEIS", mode:"total", status:"pronto_envio", canal:"consultiva", transportadora:"Azul Cargo", createdAt:now-180*M, startedAt:now-170*M, pickedAt:now-160*M, atMesaAt:now-160*M, items:[it("14410",3)], res:[{status:"ok",got:3}]},
      {...base, id:"PV-90007", num:"90007", client:"DECORA INTERIORES (EXEMPLO)", clientCode:"107", obs:"JADLOG - 3 A 5 DIAS ÚTEIS", mode:"encomenda", status:"encomenda", canal:"consultiva", transportadora:"Jadlog", createdAt:now-3*24*60*M, items:[it("15002",4,4), it("16120",10,10)]},
      {...base, id:"PV-90008", num:"90008", client:"MARCENARIA OLIVEIRA (EXEMPLO)", clientCode:"108", obs:"AZUL CARGO - DE 5 À 6 DIAS ÚTEIS", mode:"parcial", status:"pronto_envio", canal:"consultiva", transportadora:"Azul Cargo", createdAt:now-2*24*60*M, startedAt:now-2*24*60*M+20*M, pickedAt:now-2*24*60*M+30*M, atMesaAt:now-2*24*60*M+30*M, items:[it("13088",8), it("17333",12,12)], res:[{status:"ok",got:8},{status:"ok",got:0}]},
      {...base, id:"PV-90009", num:"90009", client:"ATELIÊ MADEIRA NOBRE (EXEMPLO)", clientCode:"109", obs:"AZUL CARGO - DE 5 À 6 DIAS ÚTEIS", mode:"aguarda", modeCom:"aguarda", status:"analise_compras", canal:"consultiva", transportadora:"Azul Cargo", createdAt:now-20*M, items:[it("13088",6), it("16120",8,8), it("12045",4)]},
      {...base, id:"PV-90010", num:"90010", client:"CASA LINDA PLANEJADOS (EXEMPLO)", clientCode:"110", obs:"VEM RETIRAR", mode:"encomenda", modeCom:"encomenda", status:"analise_compras", canal:"consultiva", retira:true, transportadora:"", createdAt:now-50*M, items:[it("14410",10,10), it("17333",2,2)]},
      {id:"MZ-50001", num:"0012610900001", client:"Fernanda Alves (exemplo)", canal:"ecommerce", origem:"Mercado Livre", transportadora:"Mercado Livre Coletas", mode:"total", status:"aguardando", v2:true, remessa:1, createdAt:now-30*M, mlPrazo:{limite:new Date(now+30*60*M).toISOString(), sla:"on_time", tipo:"xd_drop_off"}, items:[it("13088",1)]},
      {id:"MZ-50002", num:"0012610900002", client:"Ricardo Gomes (exemplo)", canal:"ecommerce", origem:"Mercado Livre", transportadora:"Mercado Livre Coletas", mode:"total", status:"aguardando", v2:true, remessa:1, createdAt:now-22*M, mlPrazo:{limite:new Date(Math.ceil((now+110*M)/(5*M))*5*M).toISOString(), sla:"on_time", tipo:"xd_drop_off"}, items:[it("12045",2)]},
      {id:"MZ-50003", num:"0012610900003", client:"Juliana Costa (exemplo)", canal:"ecommerce", origem:"Site", mzOrigem:3, transportadora:"Correios", mode:"total", status:"aguardando", v2:true, remessa:1, createdAt:now-15*M, items:[it("17333",1), it("16120",1)]},
      {id:"MZ-50004", num:"0012610900004", client:"Paulo Mendes (exemplo)", canal:"ecommerce", origem:"Site", transportadora:"Azul Cargo", mode:"total", status:"aguardando", v2:true, remessa:1, createdAt:now-8*M, items:[it("14410",2)]},
      {id:"MZ-50005", num:"0012610900005", client:"Ana Ribeiro (exemplo)", canal:"ecommerce", origem:"Mercado Livre", transportadora:"Mercado Livre Coletas", mode:"total", status:"pronto_envio", v2:true, remessa:1, createdAt:now-90*M, startedAt:now-70*M, pickedAt:now-68*M, atMesaAt:now-68*M, items:[it("13088",1)], res:[{status:"ok",got:1}]}
    ];
    // histórico de separações dos últimos 90 dias (para o Mapa de calor): produtos com endereço, uns bem mais pedidos que outros
    { let seedR=7; const rnd=()=>{ seedR=(seedR*16807)%2147483647; return seedR/2147483647; };
      const W=[["13088",9],["16120",6],["14410",4],["12045",3],["17333",2],["15002",1]], WT=W.reduce((s,x)=>s+x[1],0);
      const pick=()=>{ let r=rnd()*WT; for(const [c,w] of W){ if((r-=w)<0) return c; } return W[0][0]; };
      for(let k=0;k<140;k++){ const t=now-Math.floor(rnd()*90*864e5)-3*60*M, n=1+Math.floor(rnd()*3), cs=[...new Set(Array.from({length:n},pick))];
        const its=cs.map(c=>it(c,1+Math.floor(rnd()*6)));
        orders.push({...base, id:"PV-H"+(1000+k), num:String(80000+k), client:"HISTÓRICO "+(k+1)+" (EXEMPLO)", clientCode:"9"+k, obs:"", mode:"total", status:"enviado", canal:"consultiva", transportadora:"Azul Cargo",
          createdAt:t-20*M, startedAt:t-10*M, pickedAt:t, atMesaAt:t, sentAt:t+60*M, items:its, res:its.map(x=>({status:"ok",got:x.qty})), locScans:cs.filter(c=>LOCS[c] && rnd()<.85).map((c,j)=>({lc:LOCS[c], at:t-8*M+j*M, by:"u-sep"}))}); } }
    // pedidos ao fornecedor de exemplo: um atrasado e um no prazo
    const iso = ms => new Date(ms).toISOString().slice(0,10);
    const lateD = iso(now-2*864e5), okD = iso(now+6*864e5);
    const purchases = {
      "PC-ex1": { id:"PC-ex1", forn:"ZEN ACESSORIOS PARA MOVEIS LTDA", num:"", prev:lateD, createdAt:now-8*864e5, lines:[{code:"ZP0476.00003", name:"PUX.KEN 416MM BRONZE", qty:10, ped:"119193", entrega:"", sku:"13088", links:[{oid:"PV-90004", i:0, qty:4}]}] },
      "PC-ex2": { id:"PC-ex2", forn:"TORRALBA IND.COM.ART.METAIS PLAS", num:"53456", prev:okD, createdAt:now-1*864e5, lines:[{code:"7102577", name:"PUX 1689 OEIRAS DOURADO 128MM", qty:20, ped:"53456", entrega:"", sku:"17333", links:[{oid:"PV-90005", i:1, qty:6}]}] }
    };
    orders.find(o=>o.id==="PV-90004").items[0].compra = { links:[{pid:"PC-ex1", qty:4, ped:"119193", prev:lateD, fcode:"ZP0476.00003"}] };
    orders.find(o=>o.id==="PV-90005").items[1].compra = { links:[{pid:"PC-ex2", qty:6, ped:"53456", prev:okD, fcode:"7102577"}] };
    // nota fiscal de exemplo (Torralba) ainda não recebida, amarrada à pré-venda 90005
    const invoices = { "NF-43261002923986000105550010000282551000000010": { id:"NF-43261002923986000105550010000282551000000010", chave:"43261002923986000105550010000282551000000010", num:"28255", serie:"1", emissao:iso(now-2*864e5), cnpj:"02923986000105", forn:"TORRALBA IND.COM.ART.METAIS PLAS", vols:3,
      lines:[{code:"7102577", name:"PUX 1689 OEIRAS DOURADO 128MM", qty:20, un:"PC", ped:"53456", sku:"17333", alloc:[{oid:"PV-90005", i:1, qty:6}]},
        {code:"7105213", name:"PUX 1688 OEIRAS PRETO FOS 96MM", qty:50, un:"PC", ped:"53456", sku:"", alloc:[]},
        {code:"7101633", name:"PUX 200 TUCSON DOURADO", qty:40, un:"PC", ped:"53456", sku:"", alloc:[]}], received:null, createdAt:now-864e5 } };
    orders.find(o=>o.id==="PV-90005").items[1].compra.nf = [{id:"NF-43261002923986000105550010000282551000000010", num:"28255", qty:6, key:"PV-90005:1"}];
    // avisos de pré-venda ajustada para Compras
    orders.find(o=>o.id==="PV-90004").adjCompras = {at:now-3*60*M, by:"u-com", ok:false, changes:[{code:"13088", name:"PUXADOR ANIELA 128MM NIQUEL", from:2, to:4, qtyFrom:8, qtyTo:10}]};
    orders.find(o=>o.id==="PV-90007").adjCompras = {at:now-50*M, by:"u-com", ok:false, changes:[{code:"15002", name:"PUXADOR PERFIL 2M ALUMINIO", from:2, to:4, qtyFrom:2, qtyTo:4}, {code:"16120", name:"PUXADOR ZEN 160MM DOURADO", from:0, to:10, qtyFrom:0, qtyTo:10}]};
    orders.find(o=>o.id==="PV-90005").adjCompras = {at:now-30*M, by:"u-com", ok:false, changes:[{code:"17333", name:"PUXADOR ARCO 128MM ROSE", from:6, to:8, qtyFrom:6, qtyTo:8}]};
    orders.find(o=>o.id==="PV-90008").adjCompras = {at:now-20*M, by:"u-com", ok:false, changes:[{code:"17333", name:"PUXADOR ARCO 128MM ROSE", from:12, to:10, qtyFrom:12, qtyTo:10}]};
    orders.find(o=>o.id==="PV-90009").adjCompras = {at:now-10*M, by:"u-com", ok:false, changes:[{code:"16120", name:"PUXADOR ZEN 160MM DOURADO", from:6, to:8, qtyFrom:6, qtyTo:8}]};
    Object.assign(orders.find(o=>o.id==="PV-90008"), {createdBy:"u-com", startedBy:"u-sep", pickedBy:"u-sep", restarts:[{at:now-2*24*60*M+12*M, by:"u-sep", done:1}],
      hist:[{t:now-2*24*60*M+5*M, by:"u-admin", ev:"Editado pelo administrador · separador: Separador Teste"}, {t:now-2*24*60*M+40*M, by:"u-com", ev:"Pré-venda ajustada pelo Comercial · 13088 · PUXADOR ANIELA 128MM NIQUEL: 6 → 8 pç (+2)"}]});
    const users = clone(USERS0);
    Object.values(users).forEach(u=>u.addedAt=now-30*864e5);
    return {
      orders: Object.fromEntries(orders.map(o=>[o.id,o])),
      products,
      blocks: Object.assign(Object.fromEntries([[1,"B","BIN"],[2,"A","GAV"],[2,"B","COL"],[3,"A","BIN"],[3,"B","BIN"]].map(([r,l,t])=>[`R${r}-L${l}-${t}-1-4-A-F`, {r,l,t,n1:1,n2:4,c1:"A",c2:"F"}])), {
        // Rua 1, lado A (parede): 5 gaveteiros de 4 gavetas; colmeia em cima dos gaveteiros D–E; bin 9×9 em cima dos gaveteiros A–C e 6×5 em cima da colmeia
        "R1-LA-GAV-1-4-A-E": {r:1,l:"A",t:"GAV",n1:1,n2:4,c1:"A",c2:"E"},
        "R1-LA-COL-1-3-A-H": {r:1,l:"A",t:"COL",n1:1,n2:3,c1:"A",c2:"H",base:"gav",g1:"D",g2:"E"},
        "R1-LA-BIN-1-9-A-I": {r:1,l:"A",t:"BIN",n1:1,n2:9,c1:"A",c2:"I",base:"gav",g1:"A",g2:"C"},
        "R1-LA-BIN-1-5-J-O": {r:1,l:"A",t:"BIN",n1:1,n2:5,c1:"J",c2:"O",base:"col"} }),
      purchases,
      invoices,
      users,
      config: {
        picking: { useTray:true },
        mesas: { list:[{code:"MESA-001", desc:"Itens grandes / sem bandeja"}], cestas:[{code:"CESTA-001", desc:"Cesta de separação"}], colmeias:{cols:6, rows:4} },
        transportadoras: { list:{} },
        magazord_sync: {}
      }
    };
  }

  let DB;
  try{ DB = JSON.parse(ls.get(KEY) || "null"); }catch(e){ DB = null; }
  if(!DB || !DB.orders){ DB = seed();
    if(REAL){ Object.values(DB.products).forEach(p=>p.loc=""); Object.assign(DB.products, clone(REAL.products)); DB.blocks = clone(REAL.blocks); Object.assign(DB.users, clone(REAL.users)); } }
  const save = () => ls.set(KEY, JSON.stringify(DB));
  save();

  /* ---------- "banco" em memória com ouvintes ---------- */
  const listeners = new Map(); // tabela -> Set(fn)
  const table = t => (DB[t] ||= {});
  const emit = t => { const s = listeners.get(t); if(s) s.forEach(fn => setTimeout(fn, 0)); };
  function docCollection(t){
    return {
      onSnapshot(cb){
        const fn = () => cb({ docs: Object.entries(table(t)).map(([id,d]) => ({ id, exists:true, data:()=>clone(d) })) });
        if(!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t).add(fn); setTimeout(fn, 30);
        return () => listeners.get(t).delete(fn);
      },
      doc(id){ return docRef(t, id); }
    };
  }
  function docRef(t, id){
    return {
      async set(d){ table(t)[id] = clone(d); save(); emit(t); },
      async update(p){ table(t)[id] = { ...(table(t)[id] || {}), ...clone(p) }; save(); emit(t); },
      async get(){ const d=table(t)[id]; return d ? { data:clone(d), usar(){ emit(t); } } : null; },
      async delete(){ delete table(t)[id]; save(); emit(t); },
      onSnapshot(cb){
        return docCollection(t).onSnapshot(s => {
          const d = s.docs.find(x => x.id === id);
          cb(d ? { id, exists:true, data:d.data } : { id, exists:false, data:()=>undefined });
        });
      }
    };
  }
  const db = {
    collection(name){ return docCollection(name); },
    doc(path){ const [t, id] = String(path).split("/"); return docRef(t, id); }
  };

  /* ---------- usuário logado (troca pela barra de teste) ---------- */
  let meId = ls.get(UKEY) || "u-admin";
  if(!DB.users[meId]) meId = "u-admin";
  const COLORS = ["#2A5BC8","#1D845A","#B5651D","#8E44AD","#C0392B","#16A085","#7A5300","#34495E"];
  const colorOf = id => COLORS[[...String(id)].reduce((a,c)=>a + c.charCodeAt(0), 0) % COLORS.length];
  const initials = n => String(n||"?").trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase() || "?";
  const avatar = (n, c) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="${c}"/><text x="32" y="41" font-family="Arial" font-size="26" font-weight="700" fill="#fff" text-anchor="middle">${initials(n).replace(/[<&>]/g,"")}</text></svg>`);
  const prof = id => { const u = DB.users[id] || {}; return { id, name:u.name||"", email:null, avatarUrl:avatar(u.name, colorOf(id)), color:colorOf(id), isMe:id===meId, guest:false }; };
  const user = {
    async isOwner(){ return DB.users[meId]?.role === "admin"; },
    async canEdit(){ return DB.users[meId]?.role === "admin"; },
    async can(){ return null; },
    async id(){ return meId; },
    async me(){ const p = prof(meId), adm = DB.users[meId]?.role === "admin"; return { ...p, isOwner:adm, canEdit:adm }; },
    async profiles(ids){ const out = {}; [...new Set([].concat(ids))].forEach(i => out[i] = prof(i)); return out; },
    async search(q){ q = String(q||"").toLowerCase(); return Object.keys(DB.users).filter(i => (DB.users[i].name||"").toLowerCase().includes(q)).slice(0,8).map(prof); }
  };
  const downloads = {
    async save({ filename, data }){
      const blob = data instanceof Blob ? data : new Blob([data], { type: /\.pdf$/i.test(filename) ? "application/pdf" : "application/octet-stream" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { saved:true };
    }
  };
  /* liberação do gestor (mesma regra das funções liberacao_*; na versão de teste a senha fica neste navegador) */
  window.psLib = {
    async status(){ return !!DB.libPw; },
    async set(v){ if(String(v||"").length<4) throw new Error("A senha precisa ter pelo menos 4 caracteres."); DB.libPw=v; save(); return true; },
    async check(v){ if(!DB.libPw) return { ok:false, error:"O administrador ainda não definiu a senha de liberação (Usuários → Configuração)." };
      return v===DB.libPw ? { ok:true } : { ok:false, error:"Senha incorreta." }; },
    async digitacao(v, d){ if(String(d?.motivo||"").trim().length<3) return { ok:false, error:"Informe o motivo." }; const r=await this.check(v); if(!r.ok) return r;
      (DB.eanp ||= []).unshift({ id:Date.now(), criado_em:new Date().toISOString(), ...d, usuario:ls.get(UKEY)||"u-admin" }); save(); return { ok:true }; },
    async pendencias(){ return DB.eanp||[]; },
    async resolver(c){ DB.eanp=(DB.eanp||[]).filter(x=>x.codigo!==c); save(); return 1; }
  };
  /* painel do showroom sem login (mesma regra da função showroom_feed) */
  const SR_KEY = (location.hash.match(/^#showroom=([A-Za-z0-9_-]{16,})$/) || [])[1] || null;
  window.psShowroom = {
    key: SR_KEY,
    async link(rot){ if(!DB.srkey || rot){ DB.srkey = Array.from(crypto.getRandomValues(new Uint8Array(12)), b=>b.toString(16).padStart(2,"0")).join(""); save(); } return DB.srkey; },
    async feed(){ if(!DB.srkey || SR_KEY !== DB.srkey) return { error:"Link do painel inválido. Peça um novo link ao administrador." };
      const now=Date.now(), orders=Object.values(DB.orders||{}).filter(o=>o.naLoja && o.canal!=="ecommerce" && !o.deletedAt && (["aguardando","separando"].includes(o.status) || (["na_mesa","lavagem","pronto_envio"].includes(o.status) && (o.pickedAt||0) > now-7200000)))
        .map(o=>({ id:o.id, num:o.num, client:o.client, seller:o.seller, status:o.status, naLoja:o.naLoja, canal:o.canal, queuedAt:o.queuedAt, createdAt:o.createdAt, startedAt:o.startedAt, startedBy:o.startedBy, pickedAt:o.pickedAt, live:o.live, fase2:o.fase2, encParcial:o.encParcial, res:o.res,
          items:(o.items||[]).map(i=>({ code:i.code, qty:i.qty, qtyEnc:i.qtyEnc||0, encStored:i.encStored, compra:i.compra })) }));
      const names={}; orders.forEach(o=>{ if(o.startedBy) names[o.startedBy]=DB.users?.[o.startedBy]?.name||""; });
      return { cfg: DB.config?.showroom || null, orders, names }; }
  };
  /* saída da colmeia pelo celular sem login (mesma regra das funções do Supabase) */
  const HV_TOKEN = (location.hash.match(/^#cm=([A-Za-z0-9_-]{20,})$/) || [])[1] || null;
  const tokOk = t => { const k = (DB.hive_tokens ||= {})[t]; if(!k) return [null, "Link inválido."]; if(k.used_at) return [null, "Este link já foi usado."]; if(k.expires_at < Date.now()) return [null, "Este link expirou. Gere um novo QR code no computador."]; return [k, null]; };
  window.psHive = {
    token: HV_TOKEN,
    async create(oid, how){ const o = DB.orders[oid]; if(!o || !o.colmeia) throw new Error("O pedido não está em uma colmeia");
      const t = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,"0")).join("");
      (DB.hive_tokens ||= {})[t] = { oid, how, created_by: meId, expires_at: Date.now() + 2*3600e3 }; save(); return t; },
    async info(t){ const [k, err] = tokOk(t); if(err) return { error: err };
      const o = DB.orders[k.oid]; if(!o) return { error:"Pedido não encontrado." }; if(!o.colmeia) return { error:"Este pedido não está mais na colmeia." };
      return { how:k.how, by: DB.users[k.created_by]?.name || "", order: { id:o.id, num:o.num, client:o.client, colmeia:o.colmeia, status:o.status, mode:o.mode, remessa:o.remessa, arrivedAt:o.arrivedAt||null, retira:o.retira, obs:o.obs, hiveManual:o.hiveManual, aguardaOutraPv:o.aguardaOutraPv, outraPv:o.outraPv, remDe:o.remDe, remN:o.remN,
        items:(o.items||[]).map(i=>({ code:i.code, name:i.name, ean:i.ean, qty:i.qty, qtyEnc:i.qtyEnc||0, eta:i.eta, compra:i.compra })) } }; },
    async confirm(t, cm){ const [k, err] = tokOk(t); if(err) return { error: err };
      const o = DB.orders[k.oid]; if(!o || !o.colmeia) return { error:"Este pedido não está mais na colmeia." };
      if(String(o.colmeia).toUpperCase() !== String(cm).toUpperCase()) return { error:"Colmeia errada." };
      const hasEnc = (o.items||[]).some(i => i.qtyEnc > 0), arrived = !!o.arrivedAt || (o.mode==="parcial" && o.remessa===2), now = Date.now();
      let patch, result;
      if((o.remessa||1)!==2 && hasEnc && !arrived){ patch = { status:"enc_pendente", colmeia:null, sentAt1:now, saida1:k.how, saida1By:k.created_by, saidaVia:"qr", ...(o.mode!=="parcial"?{mode:"parcial", modeOrig:o.mode}:{}) }; result="parcial"; }
      else { patch = { status:"enviado", sentAt:now, saida:k.how, saidaBy:k.created_by, saidaVia:"qr" }; result="final"; }
      DB.orders[k.oid] = { ...o, ...patch }; k.used_at = now; k.used_colmeia = cm; save(); emit("orders");
      return { ok:true, result, num:o.num, colmeia:o.colmeia }; }
  };
  const RC_TOKEN = (location.hash.match(/^#rc=([A-Za-z0-9_-]{20,})$/) || [])[1] || null;
  const nfOids = n => [...new Set((n.lines||[]).flatMap(l=>(l.alloc||[]).map(a=>a.oid)))];
  const ORDER_KEYS = ["items","fase2","res1","res","status","queuedAt","arrivedAt","arrivedBy","nfRecebida","tray","trayStatus","startedAt","pickedAt","atMesaAt","mode","colmeia"];
  window.psRc = {
    token: RC_TOKEN,
    async create(nf){ const n=(DB.invoices||{})[nf]; if(!n) throw new Error("Nota não encontrada"); if(n.received) throw new Error("Esta nota já foi recebida");
      const t = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,"0")).join("");
      (DB.nf_tokens ||= {})[t] = { nf, created_by: meId, expires_at: Date.now() + 4*3600e3 }; save(); return t; },
    async info(t){ const k=(DB.nf_tokens||{})[t]; if(!k) return {error:"Link inválido."}; if(k.expires_at<Date.now()) return {error:"Este link expirou. Gere um novo QR code no computador."};
      const n=(DB.invoices||{})[k.nf]; if(!n) return {error:"Nota não encontrada."}; if(n.received) return {error:"Esta nota já foi recebida.", done:true};
      const ids=nfOids(n);
      return { by: DB.users[k.created_by]?.name||"", byId: k.created_by, nf: clone(n), orders: ids.map(id=>DB.orders[id]).filter(Boolean).map(clone),
        hive: Object.values(DB.orders).filter(o=>o.colmeia && !["enviado","excluido"].includes(o.status) && !ids.includes(o.id)).map(o=>({id:o.id, colmeia:o.colmeia, status:o.status, mode:o.mode, retira:o.retira, naLoja:o.naLoja, canal:o.canal, stub:true})),
        hiveDim: DB.config?.mesas?.colmeias || null }; },
    async write(t, table, id, data){ const k=(DB.nf_tokens||{})[t]; if(!k || k.expires_at<Date.now()) return {error:"Link expirado."};
      const n=(DB.invoices||{})[k.nf];
      if(table==="invoices"){ if(id!==k.nf) return {error:"Nota inválida."}; if(n?.received) return {error:"Esta nota já foi recebida."}; DB.invoices[id]=clone(data); save(); emit("invoices"); return {ok:true}; }
      if(table==="orders"){ if(!nfOids(n).includes(id)) return {error:"Pedido não pertence a esta nota."};
        const clean=Object.fromEntries(Object.entries(data).filter(([key])=>ORDER_KEYS.includes(key))); DB.orders[id]={...DB.orders[id], ...clone(clean)}; save(); emit("orders"); return {ok:true}; }
      return {error:"Tabela inválida."}; }
  };
  window.claude = (HV_TOKEN || RC_TOKEN || SR_KEY) ? { async use(){ return null; } } : { async use(name){ return name === "db" ? db : name === "user" ? user : name === "downloads" ? downloads : null; } };
  window.psRefresh = async () => { Object.keys(DB).forEach(emit); };
  window.psErrors = async () => { const n=Date.now(); return [
    {created_at:new Date(n-36e5).toISOString(), kind:"error", message:"TypeError: Cannot read properties of undefined (reading 'code')", source:"index.html:4890:12", url:"https://picking-serena.vercel.app/", user_agent:"Mozilla/5.0 (Linux; Android 11; KP58HYT) Chrome/120", session_id:"a1"},
    {created_at:new Date(n-72e5).toISOString(), kind:"error", message:"TypeError: Cannot read properties of undefined (reading 'code')", source:"index.html:4890:12", url:"https://picking-serena.vercel.app/", user_agent:"Mozilla/5.0 (Linux; Android 11; KP58HYT) Chrome/120", session_id:"b2"},
    {created_at:new Date(n-864e5).toISOString(), kind:"network", message:"Falha de rede em https://x.supabase.co/rest/v1/orders: Failed to fetch", source:null, url:"https://picking-serena.vercel.app/", user_agent:"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari", session_id:"c3"}]; };
  /* teste: o vídeo fica só nesta aba (não vai para nenhum servidor) */
  /* NF do e-commerce (simulação): a chave de teste termina com o id do pedido na Magazord.
     Ex.: DANFE do pedido MZ-50005 = 422612493187370001465500100001882511820 + 50005. A "impressora" responde em 4 s. */
  const NF_T = {};
  const nfT = id => NF_T[id] ||= { mz_id:id, codigo:(DB.orders?.["MZ-"+id]?.num)||id, nf_numero:String(18800+Number(id)%100), nf_chave:"422612493187370001465500100001882511820"+id,
    transportadora:DB.orders?.["MZ-"+id]?.transportadora||"", conferido_em:null, etiqueta_pedida_em:null, etiqueta_impressa_em:null };
  window.psNf = {
    async porChave(chave){ const k=String(chave||"").replace(/\D/g,""); if(k.length!==44) return null; const id=k.slice(-5); return DB.orders?.["MZ-"+id] ? nfT(id) : null; },
    async info(ids){ return (ids||[]).filter(id=>DB.orders?.["MZ-"+id]).map(nfT); },
    async pedirEtiqueta(id, re){ const n=nfT(String(id)), agora=new Date().toISOString(); if(!n.conferido_em || !re) n.conferido_em=agora; n.etiqueta_pedida_em=agora; if(re) n.etiqueta_impressa_em=null;
      setTimeout(()=>{ n.etiqueta_impressa_em=new Date().toISOString(); }, 4000); return n; },
    /* simulação: o pedido 50003 está com a etiqueta ainda não liberada pelo Mercado Livre */
    async etiqueta(id){ const n=nfT(String(id)); return id==="50003" ? {...n, etiqueta:"a_liberar", etiqueta_det:{st:"pending", sub:"buffered", limite:new Date(Date.now()+3*864e5).toISOString()}} : {...n, etiqueta:"liberada"}; },
    async tentar(id){ await new Promise(z=>setTimeout(z,1500)); return this.etiqueta(id); }
  };
  /* Fotos (simulação): desenho com o código no lugar da foto do CDN; 14410 fica "sem foto" */
  window.psImg = { async get(cods){ return (cods||[]).filter(c=>c!=="14410").map(c=>({codigo:c, url:"data:image/svg+xml,"+encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='#e9eef2'/><rect x='18' y='44' width='64' height='12' rx='6' fill='#8a99a6'/><text x='50' y='82' font-size='12' text-anchor='middle' fill='#4a5866' font-family='sans-serif'>${c}</text></svg>`)})); } };
  window.psStorage = { async upload(path, file){ return URL.createObjectURL(file); }, async remove(){ } };
  /* Contagem de estoque (simulação): tabelas no navegador; saldo do AdSomos com físico/reservado de exemplo */
  (function(){
    const CK="ps-test-contagem-v1"+(REAL?"-real1":""), uidOf=()=>ls.get(UKEY)||"u-admin";
    let T; try{ T=JSON.parse(ls.get(CK)||"null"); }catch(e){} T ||= REAL ? clone(REAL.cont) : {contagens:[], itens:[], divs:[], seq:1};
    if(!REAL && !T.contagens.some(c=>c.origem==="guardiao")){ const d=new Date(), dia=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
      ["u-est","u-admin"].forEach(u=>T.contagens.push({id:"dia-"+u, nome:"Contagem do dia "+dia.slice(8)+"/"+dia.slice(5,7), tipo:"end", arm:"est", ruas:[], lados:[], marcas:[], escopo:"sem", status:"and", origem:"guardiao", skus:["13088","12045","15002"], para:u, dia, criado_por:null, criado_em:d.toISOString(), updated_at:d.toISOString()})); }
    const save=()=>ls.set(CK, JSON.stringify(T)), subs=new Set(), ev=(t,tipo,nw,old)=>subs.forEach(cb=>cb(t,{eventType:tipo,new:nw,old:old||nw}));
    const SAL={"13088":[24,0],"12045":[40,2],"14410":[15,0],"15002":[6,3],"16120":[9,0],"17333":[12,0]};
    const nowI=()=>new Date().toISOString(), id=()=>Math.random().toString(36).slice(2)+Date.now().toString(36);
    window.psCont={
      async load(){ return clone({contagens:T.contagens, itens:T.itens, divs:T.divs}); },
      async criar(r){ const x={id:id(), status:"and", criado_em:nowI(), updated_at:nowI(), ruas:[], lados:[], marcas:[], escopo:"sem", arm:"est", ...r, criado_por:r.criado_por||uidOf()}; T.contagens.push(x); save(); ev("contagens","INSERT",x); return clone(x); },
      async atualizar(cid,p){ const x=T.contagens.find(c=>c.id===cid); if(x){ Object.assign(x,p,{updated_at:nowI()}); save(); ev("contagens","UPDATE",clone(x)); } return null; },
      async excluir(cid){ T.contagens=T.contagens.filter(c=>c.id!==cid); T.itens=T.itens.filter(i=>i.contagem_id!==cid); T.divs=T.divs.filter(d=>d.contagem_id!==cid); save(); ev("contagens","DELETE",null,{id:cid}); return null; },
      async gravarItem(r){ T.itens=T.itens.filter(i=>!(i.contagem_id===r.contagem_id&&i.endereco===r.endereco&&i.sku===r.sku)); const x={...r, updated_at:nowI()}; T.itens.push(x); save(); ev("contagem_itens","INSERT",clone(x)); return clone(x); },
      async apagarItem(cid,e,s){ T.itens=T.itens.filter(i=>!(i.contagem_id===cid&&i.endereco===e&&i.sku===s)); save(); ev("contagem_itens","DELETE",null,{contagem_id:cid,endereco:e,sku:s}); return null; },
      async gravarDiv(r){ let x=T.divs.find(d=>d.contagem_id===r.contagem_id&&d.sku===r.sku&&["saldo","aguarda","ajuste","fora"].includes(d.status)); if(x) Object.assign(x,r,{updated_at:nowI()}); else { x={id:T.seq++, ...r, updated_at:nowI()}; T.divs.push(x); } save(); ev("contagem_divergencias","UPDATE",clone(x)); return clone(x); },
      async atualizarDiv(did,p){ const x=T.divs.find(d=>d.id===did); if(!x) return null; Object.assign(x,p,{updated_at:nowI()}); save(); ev("contagem_divergencias","UPDATE",clone(x)); return clone(x); },
      async saldo(s){ await new Promise(z=>setTimeout(z,900)); if(s==="16120") throw new Error("O AdSomos não respondeu a tempo"); const v=REAL ? [REAL.radar.saldo[s] ?? 10, 0] : SAL[s]||[10,0]; return {fisico:v[0], reservado:v[1]}; },
      watch(cb){ subs.add(cb); setTimeout(()=>cb("ligado",null),0); return ()=>subs.delete(cb); }
    };
  })();
  /* Guardião do Estoque (simulação) */
  (()=>{ const K="ps-test-guardiao-v1"+(REAL?"-real1":""), dia=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);
    let G; try{ G=JSON.parse(ls.get(K)||"null"); }catch(e){}
    G ||= REAL ? {radar:clone(REAL.radar), config:clone(REAL.config)} : {config:{on:{"u-est":1}}, radar:{lido_em:new Date().toISOString(), desde:dia(90), movs:120, saldo:{"14410":-3,"16120":9,"17333":12}, parado:{"17333":dia(200)}, giro:{"16120":[14,40]}, devol:{"16120":[dia(4),"D","1001",2]}, canc:{"12045":[dia(2),"PV-90001",2]}, div:{},
      ind:[{id:"t1",n:3,sku:"13088",t:"Saldo baixado duas vezes",s:"Mostra 9, deveriam ser 16",d:[["Ajuste","-7"]],f:"Devolver +7 no Gerentec"}]}};
    window.psGd={ async fotos(){ return clone(G.fotos||{}); }, async salvarFoto(id,f){ G.fotos={...(G.fotos||{})}; if(f) G.fotos[id]=f; else delete G.fotos[id]; ls.set(K,JSON.stringify(G)); }, async avisar(){ return {status:"enviado"}; },
      async tv(){ const c=(await window.psCont.load()), h=new Date(), dia=h.getFullYear()+"-"+String(h.getMonth()+1).padStart(2,"0")+"-"+String(h.getDate()).padStart(2,"0"); return c.contagens.filter(o=>o.origem==="guardiao"&&o.dia===dia).map(o=>({id:o.para, nome:(DB.users[o.para]?.name||"").split(" ")[0], foto:G.fotos?.[o.para]||null, fim:o.status==="fin"})); },
      async load(){ return clone(G); }, async salvar(id,d){ G[id]=clone(d); ls.set(K,JSON.stringify(G)); }, watch(){ return ()=>{}; } };
  })();
  /* Rastreio do estoque no ambiente de teste (guardado neste navegador) */
  (()=>{ const K="ps-test-estoque-v1", nowI=()=>new Date().toISOString(), clone=x=>JSON.parse(JSON.stringify(x));
    let E; try{ E=JSON.parse(localStorage.getItem(K)||"null"); }catch(e){}
    E ||= {locais:[], saldos:[], vazias:[], movs:[], seq:1};
    const save=()=>{ try{ localStorage.setItem(K, JSON.stringify(E)); }catch(e){} }, subs=new Set(), ev=t=>subs.forEach(f=>{ try{ f(t,{}); }catch(e){} });
    const me=()=>ls.get(UKEY)||"u-admin";
    const sal=(l,s)=>E.saldos.find(x=>x.local===l&&x.sku===s);
    window.psEst={
      async load(){ return clone({locais:E.locais, saldos:E.saldos, vazias:E.vazias, movs:[...E.movs].reverse().slice(0,300)}); },
      async movsDe(s){ return clone(E.movs.filter(m=>m.sku===String(s)).reverse()); },
      async criarLocais(rows){ rows.forEach(r=>{ if(E.locais.some(l=>l.endereco===r.endereco)) throw new Error("Endereço já existe"); }); rows.forEach(r=>E.locais.push({...r, criado_em:nowI(), criado_por:me()})); E.locais.sort((a,b)=>a.endereco.localeCompare(b.endereco)); save(); ev("estoque_locais"); return clone(rows); },
      async excluirLocal(e){ if(E.saldos.some(x=>x.local===e)) throw new Error("Esse endereço ainda tem peças"); E.locais=E.locais.filter(l=>l.endereco!==e); save(); ev("estoque_locais"); return null; },
      async mover(s, q, de, para, tipo, endereco, ref){ s=String(s); q=+q;
        if(!(q>0)) throw new Error("Quantidade inválida"); if(de===para) throw new Error("Origem e destino são o mesmo local");
        if(/^REP-/.test(para) && !E.locais.some(l=>l.endereco===para)) throw new Error("Endereço de reposição não cadastrado");
        if(de==="REC"||/^REP-/.test(de)){ const x=sal(de,s); if((x?.qtd||0)<q) throw new Error(`Só tem ${x?.qtd||0} pç nesse local`); x.qtd-=q; if(!x.qtd) E.saldos=E.saldos.filter(y=>y!==x); }
        if(para==="REC"||/^REP-/.test(para)){ const x=sal(para,s); if(x) x.qtd+=q; else E.saldos.push({local:para, sku:s, qtd:q, updated_at:nowI()}); }
        if(para==="COL") E.vazias=E.vazias.filter(v=>v.sku!==s);
        E.movs.push({id:E.seq++, sku:s, qtd:q, de, para, tipo, endereco:endereco||null, ref:ref||null, por:me(), em:nowI()}); save(); ev("estoque_movs");
        return Object.fromEntries(E.saldos.filter(x=>x.sku===s).map(x=>[x.local,x.qtd])); },
      async marcarVazia(s, endereco){ E.vazias=E.vazias.filter(v=>v.sku!==String(s)); E.vazias.push({sku:String(s), endereco:endereco||null, por:me(), em:nowI()}); save(); ev("estoque_colmeia_vazia"); return null; },
      async tirarVazia(s){ E.vazias=E.vazias.filter(v=>v.sku!==String(s)); save(); ev("estoque_colmeia_vazia"); return null; },
      watch(cb){ subs.add(cb); setTimeout(()=>cb("ligado",null),0); return ()=>subs.delete(cb); }
    };
  })();
  /* Lucas no ambiente de teste: respostas simuladas (o de verdade usa a API no servidor) */
  window.psLucas = {
    async status(){ return { configured: !!DB.lucasOn || true, model: DB.lucasModel || "claude-sonnet-5-5", kbUpdated: new Date().toISOString(), models:["claude-sonnet-5-5","claude-haiku-5-5","claude-opus-5-5"] }; },
    async config(b){ if(b.model) DB.lucasModel=b.model; save(); return { ok:true }; },
    async chat(messages, context, thread){ await new Promise(r=>setTimeout(r, 900)); const last=messages[messages.length-1]||{}; const imgs=(last.images||[]).length, q=String(last.text||"");
      const L = (DB.lucas ||= {threads:{}, logs:[], features:[]}); thread ||= crypto.randomUUID();
      const feat = /(não tem|nao tem|seria bom|gostaria|poderia ter|dá pra criar|da pra criar|tem como criar|falta uma função)/i.test(q) ? "Pedido de função: " + q.slice(0,120) : "";
      const t = L.threads[thread] ||= { id:thread, user_id:meId, title: q ? q.split(/\s+/).slice(0,7).join(" ") : "Dúvida com print", created_at:new Date().toISOString(), msgs:0, tags:[] };
      const text = `**Modo de teste.** No sistema oficial eu respondo com base no manual completo do Picking Serena.\n\nVocê perguntou: "${q.slice(0,200)}"${imgs?`\n\nRecebi ${imgs} print(s) da tela.`:""}${feat?"\n\nEssa função ainda não existe; registrei o pedido para o Administrador avaliar.":""}\n\nTela atual: ${context?.screen||"—"}.`;
      t.msgs++; t.updated_at=new Date().toISOString(); t.screen=context?.screen||""; if(feat && !t.tags.includes("nova_funcao")) t.tags.push("nova_funcao");
      if(feat) L.features.push({ id: L.features.length+1, thread_id:thread, user_id:meId, description:feat, created_at:new Date().toISOString(), done:false });
      L.logs.push({ thread_id:thread, at:new Date().toISOString(), question:q, answer:text, screen:context?.screen||"", images:imgs }); save();
      return { text, thread, title:t.title, feature:!!feat }; },
    async threads(){ const L=DB.lucas||{threads:{}}; return { threads: Object.values(L.threads).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))).map(t=>({...t, user: DB.users[t.user_id]?.name||"Usuário"})) }; },
    async thread(id){ const L=DB.lucas||{logs:[]}; return { messages: L.logs.filter(l=>l.thread_id===id) }; },
    async features(){ const L=DB.lucas||{features:[],threads:{}}; return { features: [...L.features].reverse().map(f=>({...f, user:DB.users[f.user_id]?.name||"Usuário", doneByName: f.done_by?DB.users[f.done_by]?.name||"":"", threadTitle: L.threads[f.thread_id]?.title||""})) }; },
    async featureDone(id, done){ const f=(DB.lucas?.features||[]).find(x=>x.id===+id); if(f){ f.done=!!done; f.done_at=done?new Date().toISOString():null; f.done_by=done?meId:null; save(); } return { ok:true }; }
  };
  window.psAdmin = {
    async createUser({ name, login, role, consultiva, ecommerce }){
      const id = "u-" + Math.random().toString(36).slice(2,8);
      DB.users[id] = { name, role, active:true, consultiva: consultiva !== false, ecommerce: !!ecommerce, login: String(login||"").toLowerCase(), addedAt: Date.now() };
      save(); emit("users"); return { id, login };
    },
    async setPassword(){ return { ok:true }; }
  };

  /* ---------- barra do ambiente de teste ---------- */
  const reset = () => { ls.del(KEY); location.reload(); };
  const switchTo = id => { ls.set(UKEY, id); location.reload(); };
  window.psLogout = () => { const p=document.getElementById("tstPanel"); if(p){ p.hidden=false; document.getElementById("tstUser")?.focus(); } };
  function bar(){
    if(document.getElementById("tstBar")) return;
    const st = document.createElement("style");
    st.textContent = `#tstBar{position:fixed;z-index:900;right:env(safe-area-inset-right,0px);top:38%;display:flex;flex-direction:column-reverse;align-items:flex-end;gap:6px;max-width:calc(100% - 20px);font:600 12px/1.2 system-ui,sans-serif}
#tstPill{border:0;border-radius:10px 0 0 10px;background:#7A1FA2;color:#fff;padding:7px 12px;font:700 12px system-ui,sans-serif;letter-spacing:.06em;box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer}
#tstPanel{margin-right:8px;background:#7A1FA2;color:#fff;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:0 6px 20px rgba(0,0,0,.35);max-width:300px}
#tstPanel small{font-weight:500;opacity:.85;line-height:1.35}
#tstPanel select,#tstPanel button{font:600 13px system-ui,sans-serif;border-radius:8px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.15);color:#fff;padding:7px 8px}
#tstPanel select option{color:#111}#tstPanel button{cursor:pointer}`;
    document.head.appendChild(st);
    const b = document.createElement("div"); b.id = "tstBar";
    const roleTxt = { admin:"Administrador", supervisor:"Supervisor", comercial:"Comercial", estoque:"Estoque", separador:"Separador", conferente:"Conferente", painel:"Painel TV" };
    const me = DB.users[meId] || {};
    b.innerHTML = `<div id="tstPanel" hidden><b>AMBIENTE DE TESTE</b><small>Os dados ficam só neste navegador. Nada aqui chega à produção.</small>
      <label for="tstUser"><small>Entrar como</small></label>
      <select id="tstUser">${Object.entries(DB.users).filter(([,u])=>u.role).map(([id,u])=>`<option value="${id}" ${id===meId?"selected":""}>${u.name} · ${roleTxt[u.role]||u.role}</option>`).join("")}</select>
      <button id="tstReset" title="Apaga tudo o que foi feito no teste e volta aos pedidos de exemplo">Restaurar pedidos de exemplo</button></div>
      <button id="tstPill" aria-expanded="false" title="Ambiente de teste · ${me.name || ""}">🧪 TESTE</button>`;
    document.body.appendChild(b);
    const panel = b.querySelector("#tstPanel"), pill = b.querySelector("#tstPill");
    pill.onclick = () => { panel.hidden = !panel.hidden; pill.setAttribute("aria-expanded", String(!panel.hidden)); };
    b.querySelector("#tstUser").onchange = e => switchTo(e.target.value);
    const rs = b.querySelector("#tstReset");
    rs.onclick = () => { if(!rs.dataset.c){ rs.dataset.c = "1"; rs.textContent = "Confirmar: apagar o teste"; return; } reset(); };
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", bar); else bar();
})();
