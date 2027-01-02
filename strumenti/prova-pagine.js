#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════
   PROVA PAGINE — da eseguire PRIMA di ogni pubblicazione su main.
   Apre Amministrazione in un browser vero (Chromium headless), visita tutte
   le viste, prova con dati finti lo storico delle revisioni, la proposta delle
   risorse dalle voci e la richiesta all'app Risorse, e
   fallisce al primo errore JavaScript. La rete esterna è bloccata: la prova
   non tocca mai i dati di produzione.
   Uso:  node strumenti/prova-pagine.js      Esito: "✅ OK" (codice 0) o errori (codice 1)
   ═══════════════════════════════════════════════════════════════════════ */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const RADICE = path.resolve(__dirname, '..');
const TIPI = { '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.join(RADICE, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(RADICE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TIPI[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
const voce = (descrizione, qta, prezzo) => ({ descrizione, qta, prezzo });
const copia = (rev, righe, imponibile, extra) => ({ id: rev + 1, rev, numero: 'PREV-PROVA', origine: 'salvataggio', utente: 'prova@esempio.it', creato_il: '2027-01-0' + (rev + 1) + 'T10:00:00Z',
  contenuto: Object.assign({ numero: 'PREV-PROVA', cliente_nome: 'Cliente di prova', modalita: 'dettagliata', righe, imponibile, totale: imponibile * 1.22 }, extra) });
const STORICO = [copia(1, [voce('Palco 8x6', 1, 1200), voce('Luci', 4, 50)], 1400, { oggetto: '<img src=x onerror="window.XSS=1">' }), copia(0, [voce('Palco 6x4', 1, 1000), voce('Trasporto', 1, 90)], 1090, { oggetto: 'Prova' })];

// Risorse di prova: la tabella «allocazioni» vive in memoria, così si controlla che cosa verrebbe scritto
const ris = (id, nome, qty_totale, unita, categoria) => ({ id, nome, qty_totale, unita: unita || 'pz', categoria: categoria || 'Altro', gestione: 'quantita', deposito_base: 'd1', attiva: true });
const CATALOGO = [ris('pA', 'palco grande', 200, 'mq'), ris('pB', 'palco pedana leggero', 400, 'mq'), ris('tr', 'transenne', 100), ris('ta', 'Transenna antipanico', 11), ris('t8', 'torre 8x2', 14), ris('t6', 'torre 6x2', 8),
  ris('se', 'sedia monoscocca', 900), ris('ge', 'gruppo elettrogeno 18 kw', 1), ris('ci', 'Cisterne <img src=x onerror="window.XSS=1">', 10), ris('ba', 'Batteria trapano', 1, 'pz', 'Attrezzi')];
let MOV = [], nMov = 100; const SCRITTE = [];
for (const c of ['c1', 'c2', 'c3']) MOV.push({ id: nMov++, risorsa_id: 't8', qty: 2, cantiere_id: c, a_tipo: 'cantiere', stato: 'rientrata' }, { id: nMov++, risorsa_id: 'pB', qty: 80, cantiere_id: c, a_tipo: 'cantiere', stato: 'rientrata' }, { id: nMov++, risorsa_id: 'ci', qty: 4, cantiere_id: c, a_tipo: 'cantiere', stato: 'rientrata' });
function finta(req) {
  const u = decodeURIComponent(req.url()), m = req.method(), corpo = req.postData() ? JSON.parse(req.postData()) : null;
  if (m !== 'GET') SCRITTE.push({ m, u, corpo });
  if (u.includes('/documenti_revisioni')) return STORICO;
  if (u.includes('/risorse')) return m === 'GET' ? CATALOGO : [];
  if (u.includes('/depositi')) return [{ id: 'd1', nome: 'Deposito' }];
  if (u.includes('/allocazioni')) {
    const id = (/[?&]id=eq\.(\d+)/.exec(u) || [])[1];
    if (m === 'POST') corpo.forEach(r => MOV.push({ id: nMov++, ...r }));
    else if (m === 'PATCH') MOV.filter(r => String(r.id) === id && r.stato === 'programmata').forEach(r => Object.assign(r, corpo));
    else if (m === 'DELETE') MOV = MOV.filter(r => String(r.id) !== id);
    else if (u.includes('note=ilike')) return MOV.filter(r => r.origine === 'preventivo');
    else if (u.includes('stato=not.in')) return MOV.filter(r => !['rientrata', 'trasferita', 'annullata'].includes(r.stato));
    return MOV;
  }
  return [];
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`, errori = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('sb81_sess', JSON.stringify({ access_token: 'finto', refresh_token: 'finto', expires_at: Date.now() / 1000 + 9999 })));
  await ctx.route(u => /^https?:/.test(u.href) && !u.href.startsWith(base), r => {
    const u = r.request().url();
    if (!u.includes('/rest/v1/')) return r.abort();
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(finta(r.request())) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => errori.push(e.message));
  await p.goto(base, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  const viste = ['editor', 'lista', 'richieste', 'documenti', 'docarchivio', 'consuntivo', 'consarchivio', 'modifiche', 'referenti'];
  for (const v of viste) {
    const e = await p.evaluate(x => { try { vista(x); return null; } catch (err) { return err.message; } }, v);
    if (e) errori.push(`vista "${v}": ${e}`);
    await p.waitForTimeout(80);
  }
  const verifica = (nome, esito) => { if (!esito) errori.push('revisioni: ' + nome); };
  await p.evaluate(() => { vista('editor'); return REVISIONI.mostra('rev-box', 'preventivo', 1, { pdf() {}, vecchie: [] }); });
  verifica('riquadro con 2 revisioni', /\(2\)/.test(await p.locator('#rev-box').innerText()));
  await p.click('#rev-box .rv-cmp');
  const t = await p.locator('#cf-corpo').innerText();
  verifica('voce aggiunta', /Aggiunta[\s\S]*Luci/.test(t)); verifica('voce tolta', /Tolta[\s\S]*Trasporto/.test(t));
  verifica('voce modificata', /Modificata/.test(t)); verifica('differenza di importo', /\+€ 310,00/.test(t));
  verifica('testo mai eseguito come codice', !(await p.evaluate(() => window.XSS)));
  await p.keyboard.press('Escape'); verifica('chiusura con Esc', await p.locator('#m-confronto').count() === 0);
  await p.evaluate(() => nuovoPreventivo()); verifica('documento nuovo senza storico', !(await p.locator('#rev-box').isVisible()));

  // ── risorse proposte dalle voci ──
  const ok = (nome, esito, extra) => { if (!esito) errori.push('risorse: ' + nome + (extra ? ' → ' + JSON.stringify(extra) : '')); };
  const elenco = () => p.evaluate(() => Object.fromEntries(ATTR.map(a => [a.risorsa_id || a.nome, a.qty])));
  const uguale = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const voci = async (...t) => { await p.evaluate(x => { VOCI = x.map(([desc, qta]) => ({ desc, qta: qta || 1, prezzo: 1 })); renderVoci(); calcola(); }, t); await p.waitForTimeout(900); };
  const leggi = (...t) => p.evaluate(([c, x]) => Object.fromEntries(PROPOSTE.leggi(x.map(([t, q]) => ({ t, q: q || 1 })), c, ATTR_USO).map(y => [y.risorsa_id || y.chiave, y.qty])), [CATALOGO, t]);
  let e;
  for (const [testo, atteso] of [
    [['Noleggio di n. 20 transenne in piazza dal 23/12/2026 al 28/12/2026'], { tr: 20 }],
    [['palcoscenico 10x5 e 4x3'], { pB: 62 }], [['Nolo palco grande 6x4 alto 70 cm con stoffa'], { pA: 24 }],
    [['n. 2 torri altezza mt 8 (prezzo complessivo per le 2 torri)'], { t8: 2 }], [['Nolo torre 2x2 h 6 m completa di zavorre', 4], { t6: 4 }],
    [['n. 1 palco mt 10x8- n. 2 torri mt 8 con 2 putrelle- n. 11 transenne antipanicoMontaggio 28/12/2026'], { pB: 80, t8: 2, ta: 11 }],
    [['n. 100 sedie tipo Kartell presso il cliente'], { 'ext:sedie kartell': 100 }], [['Gruppo elettrogeno da 100 kW'], { 'ext:gruppo elettrogeno da 100 kw': 1 }],
    [['Fornitura di n. 1.000 sedie monoscocca'], { se: 1000 }], [['Trasporto di n. 50 sedie'], {}], [['Batterie per candele', 600], {}], [['Facchinaggio 4 unità e transenne'], {}] ]) {
    e = await leggi(testo); ok('lettura «' + testo[0] + '»', uguale(e, atteso), e);
  }
  await voci(['n. 20 transenne'], ['palco 8x6'], ['n. 100 sedie Kartell']);
  e = await elenco(); ok('elenco preparato da solo', uguale(e, { tr: 20, pB: 48, 'sedie kartell': 100 }), e);
  await voci(['n. 30 transenne'], ['palco 8x6'], ['n. 100 sedie Kartell']);
  e = await elenco(); ok('la quantità segue la voce', e.tr === 30, e);
  await p.evaluate(() => { attrTogli(ATTR.findIndex(a => a.risorsa_id === 'tr')); const i = ATTR.findIndex(a => a.risorsa_id === 'pB'); attrCambia(i, 0); });
  await voci(['n. 30 transenne'], ['palco 10x6'], ['n. 100 sedie Kartell'], ['n. 2 torri h 8 m']);
  e = await elenco(); ok('ciò che togli non ritorna, ciò che scambi resta', uguale(e, { pA: 60, 'sedie kartell': 100, t8: 2 }), e);
  ok('consiglio «escono insieme»', /Cisterne/.test(await p.locator('#attr-insieme').innerText()));
  const salvato = await p.evaluate(() => datiCorrenti().attrezzature);
  ok('nel database solo i campi previsti', salvato.every(a => Object.keys(a).every(k => ['risorsa_id', 'nome', 'qty', 'unita', 'reperimento', 'fornitore'].includes(k))), salvato);
  // riapertura: le scelte fatte restano, un lavoro accettato non viene toccato
  const apri = async (stato, attrezzature, righe) => { await p.evaluate(([stato, attrezzature, righe]) => { LISTA = [{ id: 9, numero: 'PREV-PROVA', stato, cantiere_id: stato === 'accettato' ? 'k1' : null, righe, attrezzature, modalita: 'dettagliata', imponibile: 1 }]; return apriPreventivo(9); }, [stato, attrezzature, righe]); await p.waitForTimeout(1100); };
  const righe = [voce('n. 30 transenne', 1, 1), voce('palco 10x6', 1, 1)];
  await apri('bozza', [{ risorsa_id: 'pA', nome: 'palco grande', qty: 60, unita: 'mq' }], righe);
  e = await elenco(); ok('riapertura con scelte già fatte', uguale(e, { pA: 60 }), e);
  await apri('bozza', [], righe); e = await elenco(); ok('bozza senza elenco: si prepara', uguale(e, { tr: 30, pB: 60 }), e);
  await apri('accettato', [], righe); e = await elenco(); ok('accettato: solo avviso', uguale(e, {}) && /riconosciuto 2 risorse/.test(await p.locator('#attr-stato').innerText()), e);
  // richiesta: si corregge nella finestra e si invia
  const ORDINE = () => MOV.filter(r => r.origine === 'preventivo').map(r => [r.risorsa_id, r.stato, r.qty]).sort();
  await p.evaluate(() => attrSuggerisci()); SCRITTE.length = 0;
  const invia = () => p.evaluate(() => { window._esito = null; inviaOrdineAttrezzature({ cantId: 'k1', cantNome: 'Prova', dal: '2099-01-10', al: '2099-01-12' }).then(r => window._esito = r || 'no'); });
  await invia(); await p.waitForSelector('#m-ordine');
  await p.click('#m-ordine .ord-az .bs'); await p.waitForFunction(() => window._esito === 'no'); ok('«Non ora» non scrive nulla', !SCRITTE.length, SCRITTE);
  await invia(); await p.waitForSelector('#m-ordine');
  await p.locator('#ord-list .attr-riga').nth(0).locator('input[type=number]').fill('120'); await p.keyboard.press('Tab');
  ok('avviso di disponibilità', /disponibili 100/.test(await p.locator('#ord-list').innerText()));
  await p.locator('#ord-list .attr-riga').nth(0).locator('input[type=number]').fill('25'); await p.keyboard.press('Tab');
  await p.evaluate(() => attrAggiungi()); await p.locator('#ord-list .attr-riga').nth(2).locator('input[list]').fill('torre 8x2'); await p.keyboard.press('Tab');
  if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
  await p.click('#ord-invia'); await p.waitForFunction(() => window._esito);
  ok('ordine inviato come corretto', JSON.stringify(ORDINE()) === JSON.stringify([['pB', 'programmata', 60], ['t8', 'programmata', 1], ['tr', 'programmata', 25]]), ORDINE());
  // uscita parziale: 10 transenne già fuori, l'aggiornamento non le ordina due volte
  { const t = MOV.find(r => r.risorsa_id === 'tr' && r.stato === 'programmata'); t.qty = 15; MOV.push({ ...t, id: nMov++, qty: 10, stato: 'in_corso' }); }
  await p.evaluate(() => { ATTR.find(a => a.risorsa_id === 'tr').qty = 30; attrTogli(ATTR.findIndex(a => a.risorsa_id === 't8')); });
  await invia(); await p.waitForSelector('#m-ordine');
  ok('avvisa di uscite e tolte', /10 già uscite, restano da preparare 20[\s\S]*torre 8x2/.test(await p.locator('#ord-note').innerText()));
  await p.click('#ord-invia'); await p.waitForFunction(() => window._esito);
  ok('uscita parziale rispettata', JSON.stringify(ORDINE()) === JSON.stringify([['pB', 'programmata', 60], ['tr', 'in_corso', 10], ['tr', 'programmata', 20]]), ORDINE());
  ok('nomi mai eseguiti come codice', !(await p.evaluate(() => window.XSS)));
  await browser.close(); server.close();
  if (errori.length) { console.log(`❌ PROVA FALLITA — ${errori.length} errore/i:`); [...new Set(errori)].forEach(e => console.log('  • ' + e)); process.exit(1); }
  console.log(`✅ OK — ${viste.length} viste aperte, storico revisioni, proposta e richiesta risorse provati, nessun errore JavaScript.`);
})().catch(e => { console.error('❌ La prova non è partita:', e.message); process.exit(1); });
