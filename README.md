# Preventivi — Amministrazione 81|00

App web (un solo file `index.html`, pubblicata con GitHub Pages) per preventivi, consuntivi e documenti:
numerazione PREV-AAAA-NNN, PDF per il cliente, archivio su Supabase.

Stile: design system v2, lo stesso dell'app Planning (variabili colore in cima a `index.html`).
Il PDF per il cliente ha uno stile suo (`CI_CSS`), separato dall'interfaccia.

## Storico revisioni

Ogni volta che il contenuto di un preventivo, consuntivo o documento cambia, il **database** ne conserva la copia
completa nella tabella `documenti_revisioni` (rev.0 = originale). L'app la legge e la confronta con `revisioni.js`.
La struttura si crea una volta con `strumenti/storico-revisioni.sql`, **prima** di pubblicare l'app.

## Risorse proposte dalle voci

Mentre si scrivono le voci, `proposte.js` riconosce le attrezzature del catalogo Risorse (quantità, mq da «8x6», altezza delle
torri) e prepara l'elenco «Attrezzature necessarie». Segue le voci solo finché il preventivo è in bozza o inviato e non rifà mai
ciò che è stato cambiato a mano. All'accettazione si apre la «Richiesta per Risorse»: si corregge e si invia (tabella `allocazioni`,
stato `programmata`, origine `preventivo`). Struttura dei dati invariata.

Prima di ogni pubblicazione su `main`: `node strumenti/prova-pagine.js` deve dare `✅ OK`.
