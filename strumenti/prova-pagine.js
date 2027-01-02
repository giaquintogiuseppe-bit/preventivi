#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════
   PROVA PAGINE — da eseguire PRIMA di ogni pubblicazione su main.
   Apre Amministrazione in un browser vero (Chromium headless), visita tutte
   le viste, prova storico e confronto delle revisioni con dati finti e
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

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`, errori = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('sb81_sess', JSON.stringify({ access_token: 'finto', refresh_token: 'finto', expires_at: Date.now() / 1000 + 9999 })));
  await ctx.route(u => /^https?:/.test(u.href) && !u.href.startsWith(base), r => {
    const u = r.request().url();
    if (!u.includes('/rest/v1/')) return r.abort();
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(u.includes('/documenti_revisioni') ? STORICO : []) });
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
  await browser.close(); server.close();
  if (errori.length) { console.log(`❌ PROVA FALLITA — ${errori.length} errore/i:`); [...new Set(errori)].forEach(e => console.log('  • ' + e)); process.exit(1); }
  console.log(`✅ OK — ${viste.length} viste aperte e storico revisioni provato, nessun errore JavaScript.`);
})().catch(e => { console.error('❌ La prova non è partita:', e.message); process.exit(1); });
