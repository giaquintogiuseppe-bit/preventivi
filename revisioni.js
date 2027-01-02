/* ═══════════════════════════════════════════════════════════════════════
   REVISIONI — storico e confronto di preventivi, consuntivi e documenti
   Le copie complete le scrive il DATABASE a ogni modifica del contenuto
   (tabella documenti_revisioni, vedi strumenti/storico-revisioni.sql):
   questo modulo le legge soltanto. Espone un solo nome globale: REVISIONI.
     REVISIONI.mostra(box, entita, id, {vecchie, pdf})  riquadro nella scheda
     REVISIONI.nascondi(box)                            documento nuovo
   Usa dalla pagina: SB_URL, SB_H, esc, eur, toast.
   ═══════════════════════════════════════════════════════════════════════ */
const REVISIONI = (function(){
  'use strict';
  const IVA={normale:'Con aliquota',split:'Split payment',esente:'Esente art. 10',ni:'Non imponibile',art7quater:'Non soggetta art. 7-quater'};
  const MODI={dettagliata:'Righe dettagliate',corpo:'Fornitura a corpo'};
  const FIRME={devcand:'De Candiziis Ivo',giuseppe:'Giuseppe Giaquinto'};
  // campo, etichetta, come si mostra
  const CAMPI_PREV=[['numero','Numero'],['data','Data','data'],['cliente_nome','Cliente'],['cliente_indirizzo','Indirizzo'],
    ['cliente_piva','P.IVA / C.F.'],['cliente_riferimento','Riferimento cliente'],['rif_richiesta','Rif. richiesta'],['oggetto','Oggetto','testo'],
    ['intro','Introduzione','testo'],['modalita','Formato',MODI],['elenco_materiali','Elenco materiali','elenco'],['iva_tipo','Regime IVA',IVA],['iva_perc','Aliquota IVA','perc'],
    ['iva_riferimento','Riferimento IVA'],['validita','Validità offerta','testo'],['note_finali','Note finali','testo']];
  const CAMPI_DOC=[['numero','Numero'],['tipo','Tipo'],['data','Data','data'],['destinatario_nome','Destinatario'],['destinatario_indirizzo','Indirizzo'],
    ['destinatario_piva','P.IVA / C.F.'],['destinatario_rif','Riferimento'],['oggetto','Oggetto','testo'],['corpo','Testo','testo'],['saluti','Saluti','testo'],['luogo','Luogo'],
    ['extra.evento','Evento'],['extra.struttura','Strutture / attrezzature','testo'],['extra.dal','Dal','data'],['extra.al','Al','data'],
    ['extra.tecnico','Responsabile'],['extra.firmatario','Firmatario',FIRME]];

  const num=x=>{ const n=parseFloat(x); return isFinite(n)?n:0; };
  const cent=x=>Math.round(num(x)*100)/100;
  const qta=x=>num(x).toLocaleString('it-IT',{maximumFractionDigits:3});
  const segno=d=>(d>0?'+':d<0?'−':'')+eur(Math.abs(d));
  const colore=d=>d>0?'var(--ok)':d<0?'var(--danger)':'var(--text2)';
  const quando=iso=>iso?new Date(iso).toLocaleString('it-IT',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
  const prendi=(c,k)=>k.split('.').reduce((o,p)=>o==null?o:o[p],c);

  // ── confronto (funzioni pure) ──────────────────────────────────────────
  function valore(c,campo){
    const v=prendi(c,campo[0]), t=campo[2];
    if(v==null||v==='') return '';
    if(t==='data'){ const p=String(v).slice(0,10).split('-'); return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:String(v); }
    if(t==='perc') return qta(v)+'%';
    if(t==='elenco') return (Array.isArray(v)?v:[v]).join('\n');
    if(t&&typeof t==='object') return t[v]||String(v);
    return String(v).replace(/\r\n/g,'\n');
  }
  const parole=s=>new Set(String(s||'').toLowerCase().split(/[^a-z0-9àèéìòù]+/).filter(Boolean));
  function somiglianza(a,b){
    const x=parole(a), y=parole(b); if(!x.size||!y.size) return 0;
    let n=0; x.forEach(w=>{ if(y.has(w)) n++; }); return n/Math.max(x.size,y.size);
  }
  // Abbina le voci: prima quelle identiche, poi stessa descrizione, poi descrizione simile; il resto è aggiunto o tolto.
  function confrontaVoci(prima,dopo,chiave,uguali){
    const a=(prima||[]).map(v=>({v})), b=(dopo||[]).map(v=>({v}));
    const passa=f=>b.forEach(y=>{ if(y.con) return; const x=a.find(k=>!k.con&&f(k.v,y.v)); if(x){ x.con=y; y.con=x; } });
    const nome=v=>String(chiave(v)||'').trim().toLowerCase();
    passa((x,y)=>nome(x)===nome(y)&&uguali(x,y));
    passa((x,y)=>nome(x)===nome(y));
    const coppie=[];
    a.forEach((x,i)=>{ if(!x.con) b.forEach((y,j)=>{ if(!y.con){ const s=somiglianza(nome(x.v),nome(y.v)); if(s>=.5) coppie.push({x,y,s,d:Math.abs(i-j)}); } }); });
    coppie.sort((p,q)=>q.s-p.s||p.d-q.d).forEach(p=>{ if(!p.x.con&&!p.y.con){ p.x.con=p.y; p.y.con=p.x; } });
    const out=[];
    b.forEach(y=>{ if(!y.con) out.push({tipo:'aggiunta',dopo:y.v});
      else { const x=y.con.v; out.push({tipo:(nome(x)===nome(y.v)&&uguali(x,y.v))?'uguale':'modificata',prima:x,dopo:y.v}); } });
    a.forEach(x=>{ if(!x.con) out.push({tipo:'tolta',prima:x.v}); });
    return out;
  }
  // Differenze parola per parola: [{t:'='|'-'|'+', s}]
  function confrontaTesto(a,b){
    const x=a.split(/(\s+)/).filter(Boolean), y=b.split(/(\s+)/).filter(Boolean), n=x.length, m=y.length;
    if(n*m>2e6) return [{t:'-',s:a},{t:'+',s:b}];           // testi enormi: interi, senza bloccare il telefono
    const L=Array.from({length:n+1},()=>new Uint32Array(m+1));
    for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--) L[i][j]=x[i]===y[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
    const out=[], metti=(t,s)=>{ const u=out[out.length-1]; if(u&&u.t===t) u.s+=s; else out.push({t,s}); };
    let i=0,j=0;
    while(i<n&&j<m){ if(x[i]===y[j]){ metti('=',x[i]); i++; j++; } else if(L[i+1][j]>=L[i][j+1]) metti('-',x[i++]); else metti('+',y[j++]); }
    while(i<n) metti('-',x[i++]); while(j<m) metti('+',y[j++]);
    return out;
  }
  function confronta(entita,prima,dopo){
    const campi=(entita==='documento'?CAMPI_DOC:CAMPI_PREV)
      .map(c=>({nome:c[1],testo:c[2]==='testo'||c[2]==='elenco',prima:valore(prima,c),dopo:valore(dopo,c)})).filter(c=>c.prima!==c.dopo);
    if(entita==='documento') return {campi,voci:[],attrezzature:[],totali:null};
    const voci=confrontaVoci(prima.righe,dopo.righe,v=>v.descrizione,(x,y)=>num(x.qta)===num(y.qta)&&cent(x.prezzo)===cent(y.prezzo));
    const attrezzature=confrontaVoci(prima.attrezzature,dopo.attrezzature,v=>v.nome,
      (x,y)=>num(x.qty)===num(y.qty)&&(x.unita||'')===(y.unita||'')&&(x.reperimento||'')===(y.reperimento||'')&&(x.fornitore||'')===(y.fornitore||''));
    return {campi,voci,attrezzature,totali:{imponibile:[num(prima.imponibile),num(dopo.imponibile)],totale:[num(prima.totale),num(dopo.totale)]}};
  }

  // ── lettura ────────────────────────────────────────────────────────────
  const aperti={};        // box → {entita,id,righe,opz}
  async function leggi(entita,id){
    const r=await fetch(SB_URL+'/rest/v1/documenti_revisioni?select=id,rev,numero,contenuto,origine,utente,creato_il&entita=eq.'+entita
      +'&doc_id=eq.'+encodeURIComponent(id)+'&order=rev.desc',{headers:SB_H,cache:'no-cache'});
    if(!r.ok) throw new Error('HTTP '+r.status);
    const j=await r.json(); if(!Array.isArray(j)) throw new Error('risposta non valida');
    return j;
  }
  function nascondi(boxId){
    delete aperti[boxId];
    const box=document.getElementById(boxId); if(box){ box.style.display='none'; box.innerHTML=''; }
  }
  async function mostra(boxId,entita,id,opz){
    if(id==null||id===''){ nascondi(boxId); return; }
    const prec=aperti[boxId];
    const st={entita,id:String(id),opz:opz||{},righe:(prec&&prec.id===String(id))?prec.righe:null};
    if(!st.righe) nascondi(boxId);       // mai lasciare a video lo storico di un altro documento
    aperti[boxId]=st;
    try{ st.righe=await leggi(entita,id); st.errore=null; }
    catch(e){ console.warn('storico revisioni',e); st.errore=e; }
    if(aperti[boxId]===st) disegna(boxId);   // nel frattempo può essere stato aperto un altro documento
  }

  // ── riquadro nella scheda ──────────────────────────────────────────────
  function disegna(boxId){
    const st=aperti[boxId], box=document.getElementById(boxId); if(!box||!st) return;
    const righe=st.righe||[], conservate=new Set(righe.map(r=>r.rev));
    // revisioni nate prima dello storico: si conosce solo l'importo
    const vecchie=(st.opz.vecchie||[]).filter(r=>r&&!conservate.has(num(r.rev))).sort((a,b)=>num(b.rev)-num(a.rev));
    if(!righe.length&&!vecchie.length&&!st.errore){ nascondi(boxId); return; }
    const conImporti=st.entita!=='documento';
    const nodi=righe.map((r,i)=>{
      const succ=righe[i+1], imp=num(r.contenuto.imponibile), d=succ?cent(imp-num(succ.contenuto.imponibile)):null;
      const comm=(st.opz.vecchie||[]).find(v=>v&&num(v.rev)===r.rev&&v.commessa&&cent(v.imponibile)===cent(imp));
      const chi=r.origine==='backup'?'recuperata dai backup':(r.utente||'');
      return '<div class="rv-item'+(i===0?' cur':'')+'"><div class="rv-top"><span class="rv-rv">'+(r.rev===0?'Originale':'rev.'+r.rev)+(i===0?' · attuale':'')
        +' <span class="rv-dt">'+esc(quando(r.creato_il))+(chi?' · '+esc(chi):'')+'</span></span>'
        +(conImporti?'<span class="rv-imp">'+eur(imp)+'</span>':'')+'</div>'
        +(comm?'<div><span class="rv-cause">🔄 commessa «'+esc(comm.commessa)+'» allineata</span></div>':'')
        +'<div class="rv-top rv-az"><span>'
          +(succ?'<button class="rv-b" data-da="'+succ.rev+'" data-a="'+r.rev+'">Cosa è cambiato</button>':'')
          +(st.opz.pdf?'<button class="rv-b" data-pdf="'+r.rev+'">PDF</button>':'')+'</span>'
        +(conImporti&&d?'<span class="rv-delta" style="color:'+colore(d)+'">'+segno(d)+'</span>':'')+'</div></div>';
    }).join('');
    const antiche=vecchie.map(r=>'<div class="rv-item"><div class="rv-top"><span class="rv-rv">rev.'+esc(r.rev)+' <span class="rv-dt">'+esc(quando(r.data||r.salvata_il))+'</span></span>'
      +(r.imponibile!=null?'<span class="rv-imp">'+eur(r.imponibile)+'</span>':'')+'</div><div class="rv-dt">Precedente allo storico: conservato solo l\'importo</div></div>').join('');
    box.innerHTML='<div class="rv-card"><div class="rv-h"><b>📜 Revisioni'+(righe.length+vecchie.length?' ('+(righe.length+vecchie.length)+')':'')+'</b>'
      +(righe.length>1?'<button class="bs rv-cmp" data-da="'+righe[righe.length-1].rev+'" data-a="'+righe[0].rev+'">⇄ Confronta</button>':'')+'</div>'
      +(st.errore?'<div class="rv-err">⚠ Storico non disponibile in questo momento</div>':'')
      +(nodi||antiche?'<div class="rv-tl">'+nodi+antiche+'</div>':'')+'</div>';
    box.style.display='block';
    box.onclick=e=>{
      const b=e.target.closest('button'); if(!b) return;
      if(b.dataset.pdf!=null){ const r=righe.find(x=>x.rev===Number(b.dataset.pdf)); if(r) st.opz.pdf(r.contenuto,r.rev); }
      else if(b.dataset.da!=null) apriConfronto(st,Number(b.dataset.da),Number(b.dataset.a));
    };
  }

  // ── finestra di confronto ──────────────────────────────────────────────
  function apriConfronto(st,da,a){
    chiudi();
    const m=document.createElement('div'); m.id='m-confronto'; m.className='mo cf-mo';
    m.setAttribute('role','dialog'); m.setAttribute('aria-modal','true'); m.setAttribute('aria-label','Confronto tra revisioni');
    const scelte=sel=>st.righe.map((r,i)=>'<option value="'+r.rev+'"'+(r.rev===sel?' selected':'')+'>'+(r.rev===0?'Originale':'rev.'+r.rev)+(i===0?' (attuale)':'')+' · '+esc(quando(r.creato_il))+'</option>').join('');
    m.innerHTML='<div class="cf-box"><div class="cf-h"><h2>⇄ Confronto '+esc(st.righe[0].numero||'')+'</h2><button class="cf-x" aria-label="Chiudi">✕</button></div>'
      +'<div class="cf-sel"><label>Prima<select id="cf-da">'+scelte(da)+'</select></label><label>Dopo<select id="cf-a">'+scelte(a)+'</select></label></div>'
      +'<div id="cf-corpo" class="cf-corpo"></div></div>';
    document.body.appendChild(m);
    const agg=()=>{
      const p=st.righe.find(r=>r.rev===Number(m.querySelector('#cf-da').value)), d=st.righe.find(r=>r.rev===Number(m.querySelector('#cf-a').value));
      m.querySelector('#cf-corpo').innerHTML=htmlConfronto(st.entita,p.contenuto,d.contenuto);
    };
    m.querySelector('#cf-da').onchange=agg; m.querySelector('#cf-a').onchange=agg;
    m.onclick=e=>{ if(e.target===m||e.target.closest('.cf-x')) chiudi(); };
    document.addEventListener('keydown',tasto);
    agg(); m.querySelector('.cf-x').focus();
  }
  const tasto=e=>{ if(e.key==='Escape') chiudi(); };
  function chiudi(){ const m=document.getElementById('m-confronto'); if(m) m.remove(); document.removeEventListener('keydown',tasto); }

  const TIPI={aggiunta:['bg','Aggiunta'],tolta:['br','Tolta'],modificata:['bo','Modificata']};
  const passaggio=(a,b)=>a===b?esc(b):'<del>'+esc(a)+'</del> <ins>'+esc(b)+'</ins>';
  const testoDiff=(a,b)=>confrontaTesto(a,b).map(p=>p.t==='='?esc(p.s):p.t==='-'?'<del>'+esc(p.s)+'</del>':'<ins>'+esc(p.s)+'</ins>').join('');
  function rigaVoce(v,dettagli,importo){
    const t=TIPI[v.tipo], x=v.prima||v.dopo, y=v.dopo||v.prima, nome=k=>String(k.descrizione||k.nome||'(senza descrizione)');
    return '<div class="cf-voce cf-'+v.tipo+'"><div class="cf-vt"><span class="bx '+t[0]+'">'+t[1]+'</span>'+(importo||'')+'</div>'
      +'<div class="cf-vn">'+(v.tipo==='modificata'?testoDiff(nome(x),nome(y)):esc(nome(y)))+'</div><div class="cf-vd">'+dettagli(x,y)+'</div></div>';
  }
  function htmlConfronto(entita,prima,dopo){
    const c=confronta(entita,prima,dopo), voci=c.voci.filter(v=>v.tipo!=='uguale'), attr=c.attrezzature.filter(v=>v.tipo!=='uguale');
    let h='';
    if(c.totali) h+='<div class="cf-tot">'+[['Imponibile',c.totali.imponibile],['Totale',c.totali.totale]].map(([n,[a,b]])=>{
      const d=cent(b-a);
      return '<div><span>'+n+'</span><b>'+eur(b)+'</b>'+(d?'<small>prima '+eur(a)+' · <span style="color:'+colore(d)+'">'+segno(d)+'</span></small>':'<small>invariato</small>')+'</div>'; }).join('')+'</div>';
    if(!c.campi.length&&!voci.length&&!attr.length) return h+'<div class="empty-s"><b>Nessuna differenza nel contenuto.</b></div>';
    if(voci.length){
      const ug=c.voci.length-voci.length;
      h+='<h3>Voci</h3>'+voci.map(v=>{
        const tot=k=>cent(num(k.qta)*num(k.prezzo)), d=cent((v.dopo?tot(v.dopo):0)-(v.prima?tot(v.prima):0));
        return rigaVoce(v,(x,y)=>'Q.tà '+passaggio(qta(x.qta),qta(y.qta))+' × '+passaggio(eur(x.prezzo),eur(y.prezzo))+' = '+passaggio(eur(tot(x)),eur(tot(y))),
          d?'<span class="rv-delta" style="color:'+colore(d)+'">'+segno(d)+'</span>':'');
      }).join('')+(ug?'<div class="cf-ug">'+ug+(ug===1?' voce invariata':' voci invariate')+'</div>':'');
    }
    if(c.campi.length) h+='<h3>Dati e testi</h3>'+c.campi.map(k=>'<div class="cf-campo"><span>'+esc(k.nome)+'</span><div>'
      +(k.testo&&k.prima&&k.dopo?testoDiff(k.prima,k.dopo):passaggio(k.prima||'(vuoto)',k.dopo||'(vuoto)'))+'</div></div>').join('');
    if(attr.length) h+='<h3>Attrezzature (uso interno)</h3>'+attr.map(v=>{
      const q=k=>qta(k.qty)+(k.unita?' '+k.unita:'')+(k.reperimento?' · '+k.reperimento:'')+(k.fornitore?' · '+k.fornitore:'');
      return rigaVoce(v,(x,y)=>passaggio(q(x),q(y))); }).join('');
    return h;
  }
  return {mostra,nascondi,confronta,confrontaTesto,confrontaVoci};
})();
