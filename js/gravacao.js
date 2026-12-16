/* Gravação da Conferência e-commerce: câmera USB do computador -> vídeo por pedido na pasta local -> cópia diária (19h) para a pasta do Google Drive.
   - Enquanto grava, cada 2 s de vídeo fica guardado no navegador (IndexedDB). Se a página fechar ou o PC cair, o vídeo é recuperado na próxima abertura.
   - O vídeo local só é apagado depois de conferido na pasta do Drive (e com mais de 7 dias). Na pasta do Drive fica 45 dias. */
(() => {
  const DIAS_LOCAL = 7, DIAS_DRIVE = 45, HORA_BK = 19, PARADO = 10*60e3, PARADO_LACRE = 30*60e3, MAX_PEND = 5;
  const DIA = /^\d{4}-\d\d-\d\d$/, NOME = /^\d+_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d.*\.(mp4|webm)$/;
  const suporta = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.indexedDB && window.showDirectoryPicker);
  const p2 = n => String(n).padStart(2,"0");
  const diaDe = t => { const d=new Date(t); return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`; };
  const horaDe = t => { const d=new Date(t); return `${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`; };
  const diasAntes = n => { const d=new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()-n); return diaDe(d); };

  /* ---- banco do navegador ---- */
  let dbP=null;
  const db = () => dbP ||= new Promise((ok,ko)=>{ const r=indexedDB.open("ps-gravacao",1);
    r.onupgradeneeded=()=>{ const d=r.result; d.createObjectStore("kv"); d.createObjectStore("recs",{keyPath:"id"}); d.createObjectStore("partes",{keyPath:["id","n"]}); };
    r.onsuccess=()=>ok(r.result); r.onerror=()=>{ dbP=null; ko(r.error); }; });
  const tx = async (st, modo, fn) => { const d=await db(); return new Promise((ok,ko)=>{ const t=d.transaction(st,modo), q=fn(t.objectStore(st)); t.oncomplete=()=>ok(q?.result); t.onerror=t.onabort=()=>ko(t.error||new Error("banco")); }); };
  const kv = k => tx("kv","readonly",s=>s.get(k)), setKv = (k,v) => tx("kv","readwrite",s=>s.put(v,k));
  const faixa = id => IDBKeyRange.bound([id,0],[id,Infinity]);

  const G = { pasta:null, drive:null, cam:null, camNome:"", stream:null, rec:null, erro:"", bk:null, bkRodando:false, pend:0, pronto:false, abrindo:null, dono:false };
  const avisa = () => { try{ api.onMuda && api.onMuda(); }catch(e){} };
  const falha = t => { G.erro=t; avisa(); return false; };
  async function perm(h, pedir){ if(!h) return false; try{ if(!h.queryPermission) return true; const o={mode:"readwrite"}; if(await h.queryPermission(o)==="granted") return true; return !!pedir && await h.requestPermission(o)==="granted"; }catch(e){ return false; } }

  /* uma aba por vez usa a câmera */
  function pegaVez(){ if(G.dono || !navigator.locks) return Promise.resolve(true);
    return new Promise(ok=>{ navigator.locks.request("ps-gravacao",{ifAvailable:true}, l=>{ if(!l){ ok(false); return; } G.dono=true; ok(true); return new Promise(()=>{}); }); }); }

  async function carrega(){ if(G.pronto || !suporta) return; G.pasta=await kv("pasta")||null; G.drive=await kv("drive")||null; G.bk=await kv("bk")||null; const c=await kv("cam"); G.cam=c?.id||null; G.camNome=c?.nome||""; G.pronto=true; }

  function caiu(){ if(!G.stream) return; G.stream=null; falha("A câmera parou. Confira o cabo USB e toque em Ativar câmera."); if(G.rec) para("câmera caiu"); }
  async function ligaCamera(){
    if(G.stream?.getVideoTracks()[0]?.readyState==="live") return true;
    const v={width:{ideal:1280}, height:{ideal:720}, frameRate:{ideal:15,max:30}}; let s;
    try{ s=await navigator.mediaDevices.getUserMedia({audio:false, video:G.cam?{...v,deviceId:{exact:G.cam}}:v}); }
    catch(e){ return falha(e.name==="NotAllowedError" ? "O navegador está bloqueando a câmera. Libere no cadeado ao lado do endereço." : e.name==="NotReadableError" ? "A câmera está em uso por outro programa. Feche o programa e tente de novo." : "Câmera não encontrada. Confira o cabo USB."); }
    G.stream=s; const t=s.getVideoTracks()[0]; t.onended=()=>{ if(G.stream===s) caiu(); }; return true;
  }
  /* deixa câmera e pasta prontas. pedir = veio de um clique: pode abrir o pedido de permissão da pasta */
  function abre(pedir){
    if(!suporta) return Promise.resolve(falha("Este navegador não grava vídeo. Use o Chrome no computador da conferência."));
    if(G.abrindo) return G.abrindo;
    return G.abrindo=(async()=>{ await carrega();
      if(!G.pasta) return falha("Escolha a câmera e a pasta dos vídeos em Configurar.");
      if(!await perm(G.pasta, pedir)) return falha("Autorize a pasta dos vídeos: toque em Ativar câmera.");
      if(!await pegaVez()) return falha("A gravação já está aberta em outra aba. Use aquela aba ou feche-a.");
      if(!await ligaCamera()) return false;
      if(G.pend>=MAX_PEND) return falha("Os vídeos não estão sendo salvos na pasta. Confira o espaço em disco.");
      G.erro=""; recupera(); avisa(); return true; })().catch(e=>falha("Não consegui ativar a gravação: "+(e.message||e))).finally(()=>{ G.abrindo=null; });
  }
  const tipo = () => ["video/mp4;codecs=avc1.42E01F","video/mp4;codecs=avc1","video/mp4","video/webm;codecs=vp9","video/webm"].find(t=>MediaRecorder.isTypeSupported(t)) || "";

  /* ---- faixa no vídeo: pedido, cliente, data e hora no canto inferior direito, gravados na própria imagem ---- */
  function faixaVideo(g, W, H, r){
    const k=W/1280, f=Math.round(24*k), pd=Math.round(14*k), max=W*0.62, d=new Date();
    const fonte=`600 ${f}px "Segoe UI", Roboto, Arial, sans-serif`; g.font=fonte; g.textBaseline="middle"; g.textAlign="right";
    const num=`#${r.num}`; let cli=r.cli, l1=cli?`${num} · ${cli}`:num;
    while(cli && g.measureText(l1).width>max){ cli=cli.slice(0,-1).trimEnd(); l1=`${num} · ${cli}…`; }
    const l2=`${p2(d.getDate())}/${p2(d.getMonth()+1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
    const w=Math.ceil(Math.max(g.measureText(l1).width, g.measureText(l2).width))+pd*2, lh=Math.round(f*1.35), h=lh*2+pd;
    g.fillStyle="#000"; g.fillRect(W-w, H-h, w, h); g.fillStyle="#fff"; g.fillText(l1, W-pd, H-h+pd/2+lh/2); g.fillText(l2, W-pd, H-h+pd/2+lh*1.5);
  }
  /* devolve a imagem da câmera já com a faixa. No Chrome o desenho acompanha cada quadro da câmera (não para com a janela minimizada) */
  function comFaixa(stream, r){
    const t=stream.getVideoTracks()[0].clone();
    if(window.MediaStreamTrackProcessor && window.MediaStreamTrackGenerator && window.VideoFrame && window.OffscreenCanvas){
      const gen=new MediaStreamTrackGenerator({kind:"video"}); let cv=null, g=null;
      new MediaStreamTrackProcessor({track:t}).readable.pipeThrough(new TransformStream({ transform(q, c){
        try{ const W=q.displayWidth, H=q.displayHeight; if(!cv || cv.width!==W || cv.height!==H){ cv=new OffscreenCanvas(W,H); g=cv.getContext("2d",{alpha:false}); }
          g.drawImage(q,0,0,W,H); faixaVideo(g,W,H,r); c.enqueue(new VideoFrame(cv,{timestamp:q.timestamp, alpha:"discard"})); } finally{ q.close(); } } })).pipeTo(gen.writable).catch(()=>{});
      return {stream:new MediaStream([gen]), fim(){ t.stop(); gen.stop(); }}; }
    const v=document.createElement("video"), cv=document.createElement("canvas"), g=cv.getContext("2d"), c=t.getSettings(); cv.width=c.width||1280; cv.height=c.height||720;
    v.muted=true; v.playsInline=true; v.srcObject=new MediaStream([t]); v.play().catch(()=>{}); const st=cv.captureStream(15);
    const tm=setInterval(()=>{ if(v.readyState<2 || t.readyState!=="live") return; if(cv.width!==v.videoWidth){ cv.width=v.videoWidth; cv.height=v.videoHeight; } g.drawImage(v,0,0); faixaVideo(g,cv.width,cv.height,r); },66);
    return {stream:st, fim(){ clearInterval(tm); t.stop(); v.srcObject=null; st.getTracks().forEach(x=>x.stop()); }};
  }

  /* ---- gravar ---- */
  let fila=Promise.resolve(); // começa e para sempre em ordem
  const emFila = fn => (fila=fila.then(fn,fn));
  function inicia(o){ return emFila(async()=>{
    if(G.rec && G.rec.oid===o.id && !G.rec.fim){ G.rec.ult=Date.now(); if(G.rec.mr.state==="recording" && G.stream) return true; }
    if(G.rec) await encerra(G.rec.fim||"trocou de pedido");
    if(!await abre(false)) return false;
    const t0=Date.now(), r={ id:`${o.id}|${t0}`, oid:o.id, num:String(o.num||"").replace(/\D/g,"")||"0", cli:String(o.client||"").replace(/\s+/g," ").trim(), t0, ult:t0, n:0, grav:Promise.resolve() };
    try{
      const mt=tipo(); r.ext=/mp4/.test(mt)?"mp4":"webm"; r.mime=mt.split(";")[0];
      r.img=comFaixa(G.stream, r); r.mr=new MediaRecorder(r.img.stream,{...(mt?{mimeType:mt}:{}), videoBitsPerSecond:1.5e6, videoKeyFrameIntervalDuration:2000 /* sem isto o MP4 só sai a cada ~7 s e uma queda perde o trecho */});
      await tx("recs","readwrite",s=>s.put({id:r.id, oid:r.oid, num:r.num, t0, ext:r.ext, mime:r.mime}));
      r.mr.ondataavailable=e=>{ if(!e.data?.size) return; const n=r.n++; r.dado=Date.now(); r.grav=r.grav.then(()=>tx("partes","readwrite",s=>s.put({id:r.id, n, b:e.data}))).catch(()=>{ r.ruim=true; }); };
      await new Promise((ok,ko)=>{ const tm=setTimeout(()=>ko(new Error("a câmera não respondeu")),5000); r.mr.onstart=()=>{ clearTimeout(tm); ok(); }; r.mr.onerror=e=>{ clearTimeout(tm); ko(e.error||new Error("gravador")); }; r.mr.start(2000); });
      r.mr.onerror=()=>{ falha("A gravação parou. Toque em Ativar câmera."); para("erro no gravador"); };
      r.dado=Date.now(); G.rec=r; G.erro=""; avisa(); return true;
    }catch(e){ try{ r.mr?.state!=="inactive" && r.mr?.stop(); }catch(x){} r.img?.fim(); await limpa(r.id).catch(()=>{}); return falha("Não consegui começar a gravar: "+(e.message||e)); }
  }); }
  async function encerra(motivo){
    const r=G.rec; if(!r) return; G.rec=null; clearTimeout(r.tm); const t1=Date.now();
    if(r.mr.state!=="inactive") await new Promise(ok=>{ const tm=setTimeout(ok,4000); r.mr.onstop=()=>{ clearTimeout(tm); ok(); }; try{ r.mr.stop(); }catch(e){ ok(); } });
    r.img?.fim();
    await r.grav; await tx("recs","readwrite",s=>s.put({id:r.id, oid:r.oid, num:r.num, t0:r.t0, t1, ext:r.ext, mime:r.mime, fim:motivo})).catch(()=>{});
    avisa(); salva(r.id); // salva na pasta sem segurar o próximo pedido
  }
  const para = motivo => emFila(()=>encerra(motivo));
  /* conferência concluída: mais 2 s para aparecer a última peça. Se a próxima DANFE vier antes, corta na hora */
  function conclui(oid){ const r=G.rec; if(!r || r.oid!==oid) return; r.fim="concluida"; r.tm=setTimeout(()=>{ if(G.rec===r) para("concluida"); },2000); }
  /* peças conferidas: continua gravando até o pedido ser embalado e lacrado (bipe da etiqueta de transporte) */
  function lacre(oid){ const r=G.rec; if(!r || r.oid!==oid || r.fim) return; r.lacre=true; r.ult=Date.now(); }
  const limpa = id => Promise.all([tx("partes","readwrite",s=>s.delete(faixa(id))), tx("recs","readwrite",s=>s.delete(id))]);

  /* ---- salvar na pasta do computador ---- */
  const salvando=new Map();
  function salva(id){ if(salvando.has(id)) return salvando.get(id);
    const p=(async()=>{
      const m=await tx("recs","readonly",s=>s.get(id)); if(!m) return;
      const l=await tx("partes","readonly",s=>s.getAll(faixa(id))); if(!l.length){ await limpa(id); return; }
      if(!await perm(G.pasta)) throw new Error("pasta sem autorização");
      const b=new Blob(l.map(x=>x.b),{type:m.mime}), dia=diaDe(m.t0), nome=`${m.num}_${dia}_${horaDe(m.t0)}${m.fim==="concluida"?"":"_incompleta"}.${m.ext}`;
      const d=await G.pasta.getDirectoryHandle(dia,{create:true}); await escreve(d, nome, b);
      const meta={f:`${dia}/${nome}`, t0:m.t0, t1:m.t1||null, mb:+(b.size/1048576).toFixed(1), fim:m.fim||"interrompida"};
      await limpa(id); try{ api.onSalvo && api.onSalvo(m.oid, meta); }catch(e){}
    })().then(()=>{}, e=>{ console.warn("gravação não salva", e); }).finally(async()=>{ salvando.delete(id); await conta(); avisa(); });
    salvando.set(id,p); return p; }
  async function escreve(dir, nome, blob){ const h=await dir.getFileHandle(nome,{create:true}), w=await h.createWritable(); try{ await w.write(blob); await w.close(); }catch(e){ try{ await w.abort(); }catch(x){} throw e; }
    const f=await h.getFile(); if(f.size!==blob.size) throw new Error("arquivo incompleto"); return f; }
  async function conta(){ const l=await tx("recs","readonly",s=>s.getAllKeys()).catch(()=>[]); G.pend=l.filter(k=>k!==G.rec?.id).length; }
  /* vídeos que não chegaram à pasta (página fechada, PC desligado, disco cheio) */
  async function recupera(){ const l=await tx("recs","readonly",s=>s.getAllKeys()).catch(()=>[]); for(const k of l) if(k!==G.rec?.id) await salva(k); }

  /* ---- backup das 19h ---- */
  const itens = async d => { const o=[]; for await(const [n,h] of d.entries()) o.push([n,h]); return o; };
  const sha = async f => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer())),b=>p2(b.toString(16))).join("");
  const arq = async (d,n) => { try{ return await (await d.getFileHandle(n)).getFile(); }catch(e){ return null; } };
  const venc = () => { const d=new Date(); if(d.getHours()<HORA_BK) d.setDate(d.getDate()-1); d.setHours(HORA_BK,0,0,0); return d.getTime(); };
  async function backup(forca, pedir){
    await carrega(); if(!G.pasta || !G.drive || G.bkRodando) return; if(!forca && (G.bk?.ok ? G.bk.em>=venc() : Date.now()-(G.bk?.em||0)<10*60e3)) return;
    const roda=async l=>{ if(!l) return; G.bkRodando=true; avisa(); let n=0, erro="";
      try{
        if(!await perm(G.pasta,pedir) || !await perm(G.drive,pedir)) throw new Error("Autorize as pastas: toque em Fazer backup agora.");
        const corteL=diasAntes(DIAS_LOCAL), corteD=diasAntes(DIAS_DRIVE);
        for(const [dia,hd] of await itens(G.pasta)){ if(hd.kind!=="directory" || !DIA.test(dia)) continue;
          const dd=dia<corteD ? null : await G.drive.getDirectoryHandle(dia,{create:true});
          for(const [nome,hf] of await itens(hd)){ if(hf.kind!=="file" || !NOME.test(nome)) continue;
            if(!dd) continue; // mais velho que o prazo do Drive: não volta para a nuvem
            const f=await hf.getFile(); if(!f.size) continue; let c=await arq(dd,nome);
            if(!c || c.size!==f.size){ c=await escreve(dd,nome,f); if(await sha(c)!==await sha(f)) throw new Error("a cópia de "+nome+" não confere"); n++; }
            if(dia<corteL) await hd.removeEntry(nome); } // já está na pasta do Drive: libera espaço no computador
          if(dia<corteL && !(await itens(hd)).length) await G.pasta.removeEntry(dia).catch(()=>{}); }
        for(const [dia,hd] of await itens(G.drive)){ if(hd.kind!=="directory" || !DIA.test(dia) || dia>=corteD) continue;
          for(const [nome,hf] of await itens(hd)) if(hf.kind==="file" && NOME.test(nome)) await hd.removeEntry(nome);
          if(!(await itens(hd)).length) await G.drive.removeEntry(dia).catch(()=>{}); }
      }catch(e){ erro = e.name==="QuotaExceededError" ? "Sem espaço no disco ou no Drive." : (e.message||String(e)); }
      G.bk={em:Date.now(), ok:!erro, n, erro}; await setKv("bk",G.bk).catch(()=>{}); G.bkRodando=false; avisa(); };
    return navigator.locks ? navigator.locks.request("ps-gravacao-bk",{ifAvailable:true},roda) : roda(true);
  }

  setInterval(()=>{ const r=G.rec, t=Date.now();
    if(r && r.lacre && !r.fim && t-r.ult>PARADO_LACRE){ falha("A gravação parou: 30 minutos sem bipar a etiqueta. Toque em Ativar câmera."); para("parada no lacre"); }
    else if(r && !r.lacre && !r.fim && t-r.ult>PARADO) para("parada"); // ninguém bipa há 10 min: fecha este vídeo; o próximo bipe começa outro
    else if(r && !r.fim && t-r.dado>30e3){ G.stream?.getTracks().forEach(x=>x.stop()); caiu(); } // câmera travada: não chega imagem
  }, 3000);
  setInterval(()=>{ if(!suporta) return; if(G.dono && G.pend && !G.rec) recupera(); backup(false).catch(()=>{}); }, 60e3);
  if(suporta) setTimeout(()=>backup(false).catch(()=>{}), 20e3);

  const api = window.psGrav = { G, suporta, abre, inicia, para, conclui, lacre, backup, onMuda:null, onSalvo:null,
    carrega,
    solta(){ if(!G.rec && G.stream){ G.stream.getTracks().forEach(t=>{ t.onended=null; t.stop(); }); G.stream=null; } }, // saiu da tela: desliga a câmera
    async sai(){ await para("saiu da tela"); api.solta(); avisa(); },
    async cameras(){ let l=await navigator.mediaDevices.enumerateDevices(); if(!l.some(d=>d.kind==="videoinput" && d.label)){ const s=await navigator.mediaDevices.getUserMedia({video:true}); l=await navigator.mediaDevices.enumerateDevices(); s.getTracks().forEach(t=>t.stop()); } return l.filter(d=>d.kind==="videoinput").map(d=>({id:d.deviceId, nome:d.label||"Câmera"})); },
    async usaCamera(id, nome){ await para("trocou a câmera"); api.solta(); G.cam=id; G.camNome=nome; await setKv("cam",{id,nome}); },
    async escolhe(qual){ const h=await window.showDirectoryPicker({id:"ps-"+qual, mode:"readwrite"}); const o=qual==="pasta"?G.drive:G.pasta;
      if(o?.isSameEntry && await o.isSameEntry(h)) throw new Error("A pasta do Drive precisa ser diferente da pasta dos vídeos."); G[qual]=h; await setKv(qual,h); avisa(); return h.name; },
    /* abre um vídeo salvo: na pasta do computador ou, se já saiu de lá, na do Drive */
    async arquivo(f){ await carrega(); const [dia,nome]=String(f).split("/"); for(const h of [G.pasta,G.drive]){ if(!h || !await perm(h,true)) continue; try{ return await (await (await h.getDirectoryHandle(dia)).getFileHandle(nome)).getFile(); }catch(e){} } return null; }
  };
})();
