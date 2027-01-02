/* ═══════════════════════════════════════════════════════════════════════
   PROPOSTE — dalle voci del preventivo alle risorse da far uscire
   Funzioni pure: non leggono e non scrivono nulla, non toccano la pagina.
     PROPOSTE.leggi(voci, catalogo, uso)  → elenco di risorse proposte
     PROPOSTE.abituali(presenti, catalogo, uso) → cosa di solito esce insieme
     PROPOSTE.contaUso(movimenti)         → uso = quante commesse e con cosa
   voci     [{t:testo, q:quantità della riga}]
   catalogo righe della tabella `risorse`
   Nessun nome di risorsa è scritto qui: valgono le parole del catalogo, più
   i sinonimi del mestiere (palcoscenico = pedana = palco…).
   ═══════════════════════════════════════════════════════════════════════ */
const PROPOSTE=(function(){
  'use strict';
  const num=x=>{ const n=parseFloat(x); return isFinite(n)?n:0; };
  const arr=x=>Math.round(x*100)/100;
  const piano=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[×✕]/g,'x').replace(/[’`]/g,"'").replace(/²/g,'2');
  const radice=w=>w.length>4?w.replace(/[aeiou]+$/,''):w;

  // parole che non distinguono una risorsa da un'altra
  const VUOTE=new Set(('con per dei del della delle degli dal dalla dai all alla alle allo nel nella sul sulla tra fra una uno the tipo circa mod '
    +'cad euro pezzi pezzo unita noleggio nolo fornitura montaggio smontaggio posa opera successivo').split(' '));
  // stesso oggetto, parole diverse (radici)
  const SINONIMI={palcoscenic:'palc',palchett:'palc',pedan:'palc',praticabil:'palc',passerell:'palc',barrier:'transenn',
    generator:'elettrogen',poltroncin:'poltron',ombrellon:'ombrellon',plasticat:'plastic',plexiglass:'plexiglas',plexiglas:'plexiglas',cristall:'cristal',cristal:'cristal'};
  // varianti: se il testo ne cita una che la risorsa non ha, NON è quella risorsa
  const VARIANTI=new Set(['kartell','cristal','plexiglas','pieghevol','circolar','tond','fung','tub','snack','tubo','pium','forex','usb']);
  // una riga che comincia così descrive un lavoro, non un oggetto che esce dal magazzino
  const LAVORI=/^(trasport|facchin|puliz|personal|assistenz|manodoper|collaud|rivestiment|spes|stamp|banner|grafic|movimentaz|scaric|caric|rimoz|intervent|ancoragg|batteri|elettricist|animaz|custod|ricover|deposit|permess|oner|progett|redaz|trasfert|consulenz|accoglienz|presid|sorveglianz|ripristin|sistemaz|messa|portal)/;

  function parole(s){
    return piano(s).replace(/\b[a-z]{2,}\d\w*/g,' ').replace(/grupp[oi]\s+\S*(?:tr?rogen|ttrogen)\w*/g,' elettrogeno ').replace(/transenn[ae]\s+orso\s?grill?/g,' orsogrill ').replace(/orso\s?grill?\b/g,'orsogrill').replace(/\b(?:guid[ae]|tappet[oi])\s+(?:ross|ner|bord|blu|grig)\w*/g,' moquette ')
      .replace(/\d+([.,]\d+)?/g,' ').split(/[^a-z]+/).filter(w=>w.length>=3&&!VUOTE.has(w)).map(radice).map(w=>SINONIMI[w]||w);
  }
  // tollera un solo errore di battitura nelle parole lunghe (tendifex / tendiflex)
  function simili(a,b){
    if(a===b) return true;
    if(a[0]!==b[0]||Math.min(a.length,b.length)<6||Math.abs(a.length-b.length)>1) return false;
    let i=0; while(i<a.length&&i<b.length&&a[i]===b[i]) i++;
    return a.slice(i+1)===b.slice(i+1)||a.slice(i)===b.slice(i+1)||a.slice(i+1)===b.slice(i);
  }
  // (le parole lunghe valgono anche incollate alla successiva: «antipanicoMontaggio»)
  const contiene=(lista,w)=>lista.some(x=>simili(x,w)||(w.length>=7&&x.startsWith(w)));

  // via date, orari, durate: sono numeri che non c'entrano con le quantità
  function senzaDate(s){
    return piano(String(s||'').replace(/\.\s+(?=[A-ZÀ-Ý][a-zà-ÿ])/g,'\n'))
      .replace(/\b\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/g,' ')
      .replace(/\b\d{1,2}\s*[°º]/g,' ')
      .replace(/\b\d{1,2}(\s*(?:,|e|al|-|–)\s*\d{1,2})*\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)(\s+\d{4})?/g,' ')
      .replace(/\bore\s+\d{1,2}([:.]\d{2})?/g,' ').replace(/\b\d{1,2}:\d{2}\b/g,' ')
      .replace(/\b20\d\d(\s*\/\s*(20)?\d\d)?\b/g,' ')
      .replace(/(€|euro)\s*\d+([.,]\d+)?/g,' ').replace(/\b\d+([.,]\d+)?\s*(€|euro)/g,' ')
      .replace(/\b\d+\s*(giorni|giorno|giornate|giornata|gg|ore|mesi|mese|settimane)\b/g,' ')
      .replace(/\b(\d{1,3})\.(\d{3})\b/g,'$1$2').replace(/(\d),(\d)/g,'$1.$2');
  }
  const CIFRE={due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10};

  // misure citate, in metri: «4x4», «h 8 m», «mt 8», «da 180»
  function misure(s){
    const out=[], lati=[]; let m;
    const metri=n=>n>20?arr(n/100):n;
    const r=/(\d+(?:\.\d+)?)\s*(?:m|mt|ml|cm)?\s*x\s*(?:h\s*)?(\d+(?:\.\d+)?)/g;
    while((m=r.exec(s))){ const a=metri(num(m[1])), b=metri(num(m[2])); lati.push([a,b]); out.push(a,b); }
    const alt=[]; const h=/(?:\bh|altezz\w*|alt[oaie]|\bmt|\bml|\bm)\.?\s*(?:di\s*|mt\s*|m\s*)?(\d+(?:\.\d+)?)(?!\s*(?:\.\d|x|\s*x|q))|\b(\d+(?:\.\d+)?)\s*(?:m|mt|metri)\b(?!\s*x)/g;
    while((m=h.exec(s))) alt.push(metri(num(m[1]||m[2])));
    const da=/\bda\s+(\d{2,3})\b(?!\s*kw)/g; while((m=da.exec(s))) out.push(metri(num(m[1])));
    return {lati,tutte:out.concat(alt)};
  }
  const potenza=s=>{ const m=/(\d+(?:\.\d+)?)\s*kw/.exec(s); return m?num(m[1]):0; };
  const mqCitati=s=>{ let t=0,m; const r=/(\d+(?:\.\d+)?)\s*(?:mq|m2)\b|\bmq\s*(\d+(?:\.\d+)?)/g; while((m=r.exec(s))) t=t||num(m[1]||m[2]); return t; };
  const aSuperficie=r=>/^(mq|m2|m²)$/i.test(String(r.unita||'').trim())||/moquette/i.test(r.nome||'')&&!/\d\s*mq/i.test(r.nome||'');

  function prepara(catalogo){
    return (catalogo||[]).filter(r=>r&&r.id&&r.attiva!==false&&r.gestione!=='consumabile').map(r=>{
      const p=parole(r.nome), s=senzaDate(r.nome);
      return {r,testa:p[0]||'',resto:p.slice(1).filter(w=>w!==p[0]),tutte:p,mis:misure(s).tutte,kw:potenza(s),attrezzo:/^attrezz/i.test(r.categoria||'')};
    }).filter(x=>x.testa);
  }

  // spezza una voce in pezzi che parlano di una cosa sola
  function pezzi(testo){
    const out=[]; let altro=false;      // la quantità della riga vale solo per la prima cosa nominata
    if(/^\W*(?:servizio (?:di |specialistico di )?)?(?:personal|facchin|manodoper|trasfert|puliz|manoval)/.test(piano(testo))) return out;
    senzaDate(testo).replace(/(\D)[-–—](?=\s*n\.)/g,'$1\n').split(/[\n;•:()]|,(?!\d)|\s[-–—]\s?/).forEach(frase=>{
      frase=(frase||'').trim(); if(!frase) return;
      const prime=frase.replace(/^(?:n\.?\s*)?[\d.]*\s*/,'').split(/[^a-z]+/).filter(w=>w.length>2);
      if(LAVORI.test(prime[0]||'')||/facchin|fornit[aeio] dal/.test(frase)) return;
      // «… con 4 torri», «… e n. 4 specchi»: la seconda cosa ha una quantità sua
      const parti=frase.replace(/(\S+)\s+(?=nr?\.?\s*\d+\s+[a-z]{3})/g,(m,w)=>/^(per|le|i|gli|in|da|a)$/.test(w)?m:w+'\n')
        .split(/\n|\s+(?:con|e|ed|\+)\s+(?=(?:n\.?\s*)?\d+\s+[a-z]{3})|\s+(?:e|ed|\+)\s+(?=[a-z]{3})/);
      parti.forEach(t=>{
        if(!t||!t.trim()) return;
        // ciò che segue «con», «per», «presso»… descrive, non è da far uscire
        const corta=t.replace(/\b(?:con|senza|per|presso|compres[aeio]|complet[aeio]|rivestit[aeio]|comprensiv[aeio]|necessitan[oe]|inclus[aeio] nel(?:la)?|sotto|a servizio|all?[aeo]?|ai|agli|nell?[ao]?)\b.*$/,'');
        if(corta.trim()) out.push({t:corta.trim(),frase,sola:parti.length===1,prima:!altro});
        if(parole(t).length) altro=true;
      });
    });
    return out;
  }

  function quantita(t,frase,posTesta,q){
    const davanti=t.slice(0,posTesta); let m=/(?:^|[^\dx.])(?:n(?:r|um)?\.?\s*)?(\d+)\s+(?:[a-z']+\s+){0,3}$/.exec(davanti);
    let n=m?parseInt(m[1],10):0;
    if(!n){ m=new RegExp('\\b('+Object.keys(CIFRE).join('|')+')\\s+(?:[a-z]+\\s+){0,2}$').exec(davanti); if(m) n=CIFRE[m[1]]; }
    if(!n){ m=/\bn\.?\s*(\d+)\s*$/.exec(t)||/\bn\.?\s*(\d+)\s*$/.exec(frase); if(m) n=parseInt(m[1],10); }
    const riga=(q>1&&Number.isInteger(q))?q:0;
    if(n>1) return {n,certa:true};
    if(riga) return {n:riga,certa:true};
    return {n:1,certa:!!n};
  }

  function leggi(voci,catalogo,uso){
    const C=prepara(catalogo), teste=[...new Set(C.map(x=>x.testa))], lavori=(uso&&uso.commesse)||{};
    const trovate=new Map();
    (voci||[]).forEach((v,iv)=>{
      
      pezzi(v.t).forEach(({t,frase,sola,prima})=>{
        const pp=parole(t);
        const i=pp.findIndex(w=>teste.some(h=>simili(h,w)));
        if(i<0) return;
        let mis=misure(t); const kw=potenza(t), testa=teste.find(h=>h===pp[i])||teste.find(h=>simili(h,pp[i]));
        const qual=pp.filter((w,k)=>k!==i), varianti=qual.filter(w=>VARIANTI.has(w)), mq=mqCitati(t)||(testa==='moquett'||testa==='palc'?mqCitati(senzaDate(v.t)):0);
        if(testa==='palc'&&sola&&!mis.lati.length) mis=misure(frase);
        const voti=C.filter(x=>x.testa===testa).map(x=>{
          const nominata=x.resto.some(w=>contiene(qual,w));
          const escl=varianti.some(w=>!contiene(x.tutte,w))||(kw&&x.kw&&kw>x.kw*1.25);
          let s=0;
          x.resto.forEach(w=>{ s+=contiene(qual,w)?3:-0.4; });
          if(x.mis.length&&mis.tutte.length){
            const comuni=x.mis.filter(a=>mis.tutte.some(b=>Math.abs(a-b)<0.01)).length;
            s+=comuni===x.mis.length?4:comuni?1.5:-2;
          }
          if(x.attrezzo&&x.resto.some(w=>!contiene(qual,w))) s-=99;                       // gli attrezzi solo se nominati per intero
          if((mis.lati.length||mq)&&testa==='palc') s+=aSuperficie(x.r)?2:-3;
          if((mq||num(v.q)>60)&&/moquett/.test(testa)) s+=/\d\s*mq/i.test(x.r.nome)?-1:/mq/i.test(x.r.nome)?0.6:0;
          if(!(num(x.r.qty_totale)>0)) s-=0.8;
          s+=Math.min(1.2,Math.log2(1+num(lavori[x.r.id]))/4);
          if(testa==='mobil'&&!nominata) s-=99;                                            // «bagni chimici mobili»: aggettivo, non un mobile
          return {x,s,escl,nominata};
        }).filter(o=>o.s>-50).sort((a,b)=>b.s-a.s||String(a.x.r.nome).localeCompare(String(b.x.r.nome)));
        if(!voti.length) return;
        const buone=voti.filter(o=>!o.escl), dove=v.t.trim();
        const posTesta=(()=>{ let k=-1; t.split(/[^a-z]+/).filter(Boolean).some(w=>{ if(parole(w)[0]&&simili(parole(w)[0],pp[i])||w==='gruppo'&&testa==='elettrogen'){ k=t.search(new RegExp('\\b'+w+'\\b')); return true; } return false; }); return k<0?t.length:k; })();
        const qt=quantita(t,frase,posTesta,prima?num(v.q):0);
        let p;
        if(!buone.length){
          // la cosa c'è in catalogo, ma non in questa variante (sedie Kartell, gruppo da 100 kW)
          const nome=t.slice(posTesta).replace(/\s+/g,' ').replace(/\s(?:a|di|da)\s+(?!\d).*$|\stipo(?=\s)/,'').replace(/\s+\d+(\.\d+)?\s*$/,'').trim().slice(0,50);
          p={chiave:'ext:'+nome,risorsa_id:'',nome,unita:'',qty:qt.n,certa:qt.certa,altre:voti.slice(0,3).map(o=>o.x.r.id),gruppo:testa};
        } else {
          const r=buone[0].x.r; let qty=qt.n, certa=qt.certa;
          if(aSuperficie(r)){
            const area=mis.lati.reduce((s,l)=>s+l[0]*l[1],0);
            if(area){ qty=arr(area*(qt.certa&&qt.n>1?qt.n:1)); certa=true; }
            else if(mq){ qty=mq; certa=true; }
            else if(testa==='palc'){ qty=0; certa=false; }                                   // senza misure non si inventano i mq
            else { qty=num(v.q)>1?num(v.q):0; certa=qty>0; }
            if(testa!=='palc') qty=Math.ceil(qty);
          }
          p={chiave:r.id,risorsa_id:r.id,nome:r.nome,unita:r.unita||'',qty,certa,altre:buone.slice(1,5).filter(o=>o.s>-3).map(o=>o.x.r.id),gruppo:testa,nominata:buone[0].nominata};
        }
        p.da=dove; p.voce=iv;
        const gia=trovate.get(p.chiave);
        if(!gia){ trovate.set(p.chiave,p); return; }
        gia.ripetuta=gia.ripetuta||gia.voce!==iv;
        if(!p.certa) return;
        if(!gia.certa){ gia.qty=p.qty; gia.certa=true; }
        else if(gia.qty!==p.qty){ gia.qty=arr(gia.qty+p.qty); gia.voce=iv; }   // stessa quantità: è la stessa cosa ripetuta
      });
    });
    // «palco 8x6» e più sotto «palco 8x6 Pilosio»: resta quella chiamata per nome
    const tutte=[...trovate.values()];
    return tutte.filter(p=>!p.risorsa_id||p.nominata||!tutte.some(k=>k!==p&&k.nominata&&k.gruppo===p.gruppo&&(k.qty===p.qty||!p.certa)));
  }

  // movimenti verso i cantieri → quante commesse per risorsa, e quali risorse insieme
  function contaUso(mov){
    const per={}; 
    (mov||[]).forEach(m=>{ if(!m||!m.cantiere_id||m.a_tipo==='deposito'||m.stato==='annullata') return;
      const c=per[m.cantiere_id]=per[m.cantiere_id]||{}; c[m.risorsa_id]=Math.max(c[m.risorsa_id]||0,num(m.qty)); });
    const commesse={}; Object.values(per).forEach(c=>Object.keys(c).forEach(r=>{ commesse[r]=(commesse[r]||0)+1; }));
    return {commesse,insieme:Object.values(per)};
  }
  // almeno 3 commesse in comune e almeno 2 uscite su 5
  function abituali(presenti,catalogo,uso){
    const C=prepara(catalogo), ids=new Set(presenti), teste=new Set(C.filter(x=>ids.has(x.r.id)).map(x=>x.testa)), out={};
    if(!uso) return [];
    ids.forEach(a=>{ const con=uso.insieme.filter(c=>a in c); if(con.length<3) return;
      const n={}; con.forEach(c=>Object.keys(c).forEach(b=>{ if(!ids.has(b)) (n[b]=n[b]||[]).push(c[b]); }));
      Object.keys(n).forEach(b=>{ const f=n[b].length/con.length; if(n[b].length>=3&&f>=.4&&!(out[b]&&out[b].f>=f)){ const q=n[b].sort((x,y)=>x-y); out[b]={f,volte:n[b].length,su:con.length,con:a,qty:q[Math.floor((q.length-1)/2)]}; } }); });
    return Object.keys(out).map(id=>{ const x=C.find(k=>k.r.id===id); return x&&!teste.has(x.testa)?Object.assign({r:x.r},out[id]):null; }).filter(Boolean).sort((a,b)=>b.f-a.f).slice(0,4);
  }
  return {leggi,abituali,contaUso};
})();
if(typeof module!=='undefined') module.exports=PROPOSTE;
