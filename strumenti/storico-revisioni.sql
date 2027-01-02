-- ═══════════════════════════════════════════════════════════════════════
-- STORICO REVISIONI di preventivi, consuntivi e documenti aziendali
-- Da eseguire UNA volta sul database, PRIMA di pubblicare l'app.
-- Ripetibile senza danni: se è già stato eseguito non duplica nulla.
--
-- Come funziona: ogni volta che il CONTENUTO di un documento cambia (da qualunque
-- app: Amministrazione, Gestionale, connettore) il database ne conserva da solo la
-- copia completa, numerata rev.0 (originale), rev.1, rev.2…
-- Cambiare solo lo stato, la commessa o le fatture collegate NON crea revisioni.
-- Le copie si possono solo leggere: nessuna app può modificarle o cancellarle, e
-- restano anche se il documento viene eliminato.
-- ═══════════════════════════════════════════════════════════════════════
begin;
-- nessuno salva mentre si prepara lo storico (pochi istanti)
lock table public.preventivi, public.consuntivi, public.documenti_aziendali in share row exclusive mode;

create table if not exists public.documenti_revisioni (
  id        bigint generated always as identity primary key,
  entita    text not null check (entita in ('preventivo','consuntivo','documento')),
  doc_id    text not null,
  numero    text,
  rev       integer not null check (rev >= 0),
  contenuto jsonb not null,
  origine   text not null default 'salvataggio' check (origine in ('salvataggio','iniziale','backup')),
  utente    text,
  creato_il timestamptz not null default now(),
  unique (entita, doc_id, rev)
);
comment on table public.documenti_revisioni is
  'Copie complete delle revisioni di preventivi, consuntivi e documenti. Scrive solo il trigger trg_zz_revisione; le app leggono soltanto.';

alter table public.documenti_revisioni enable row level security;
drop policy if exists "operativo lettura" on public.documenti_revisioni;
create policy "operativo lettura" on public.documenti_revisioni
  for select to authenticated
  using ((select e_admin()) or (select ha_area('operativo')));
revoke all on public.documenti_revisioni from public, anon, authenticated, service_role;
grant select on public.documenti_revisioni to authenticated, service_role;

-- i documenti aziendali non avevano il numero di revisione (preventivi e consuntivi sì)
alter table public.documenti_aziendali add column if not exists rev integer default 0;

-- Le sole parti che formano il documento (niente stato, fatture, commessa, date tecniche).
create or replace function public.rev_contenuto(p_entita text, r jsonb) returns jsonb
language sql immutable set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(jsonb_strip_nulls(r)) e
  where e.value not in ('""'::jsonb, '[]'::jsonb)
    and e.key = any (case p_entita
      when 'documento' then array['numero','tipo','data','destinatario_nome','destinatario_indirizzo',
        'destinatario_piva','destinatario_rif','oggetto','corpo','saluti','luogo','extra']
      else array['numero','data','cliente_nome','cliente_indirizzo','cliente_piva','cliente_riferimento',
        'rif_richiesta','oggetto','intro','modalita','elenco_materiali','righe','attrezzature',
        'imponibile','iva_tipo','iva_perc','iva_importo','totale','a_carico_cliente','iva_riferimento',
        'validita','note_finali'] end)
$$;

-- Versione usata solo per capire se qualcosa è cambiato: toglie gli importi ricavati dagli altri,
-- arrotonda ai centesimi e ignora la differenza fra i tipi di "a capo".
create or replace function public.rev_impronta(c jsonb) returns jsonb
language sql immutable set search_path to 'public' as $$
  select replace((c - 'iva_importo' - 'a_carico_cliente' - 'imponibile' - 'totale')::text, '\r\n', '\n')::jsonb
    || jsonb_build_object('imponibile', round(coalesce((c->>'imponibile')::numeric, 0), 2),
                          'totale',     round(coalesce((c->>'totale')::numeric, 0), 2))
$$;

create or replace function public.trg_revisione_documento() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_ent text := tg_argv[0];
  v_new jsonb; v_old jsonb; v_rev integer; v_utente text;
begin
  begin   -- se lo storico ha un problema, il salvataggio del documento NON deve bloccarsi
    v_utente := nullif(coalesce(auth.jwt()->>'email', ''), '');
    v_new := rev_contenuto(v_ent, to_jsonb(new));

    if tg_op = 'INSERT' then
      insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, utente)
      values (v_ent, new.id::text, new.numero, 0, v_new, v_utente);
      new.rev := 0;
      return new;
    end if;

    select max(rev) into v_rev from documenti_revisioni where entita = v_ent and doc_id = old.id::text;
    v_old := rev_contenuto(v_ent, to_jsonb(old));
    if v_rev is null then   -- documento mai registrato: prima si mette al sicuro com'era
      v_rev := coalesce(old.rev, 0);
      insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, origine, creato_il)
      values (v_ent, old.id::text, old.numero, v_rev, v_old, 'iniziale', coalesce(old.aggiornato_il, old.creato_il, now()));
    end if;

    if rev_impronta(v_new) is distinct from rev_impronta(v_old) then
      v_rev := v_rev + 1;
      insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, utente)
      values (v_ent, new.id::text, new.numero, v_rev, v_new, v_utente);
    end if;
    new.rev := v_rev;       -- il numero lo decide sempre il database
  exception when others then
    raise warning 'storico revisioni: % % non registrata: %', v_ent, new.numero, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.trg_revisione_documento() from public, anon, authenticated;
revoke all on function public.rev_contenuto(text, jsonb) from public, anon, authenticated;
revoke all on function public.rev_impronta(jsonb) from public, anon, authenticated;

-- ── Punto di partenza ──────────────────────────────────────────────────
-- Preventivi: recupera le versioni precedenti dai backup notturni (30 giorni) e poi quella attuale.
-- La versione attuale tiene il numero di revisione che il preventivo ha già oggi.
with snap as (
  select p->>'id' as doc_id, b.creato_il as visto, p as riga, rev_contenuto('preventivo', p) as c
  from backup_snapshots b cross join lateral jsonb_array_elements(b.dati->'preventivi') p
  where b.dati ? 'preventivi' and jsonb_typeof(b.dati->'preventivi') = 'array'
  union all
  select t.id::text, 'infinity'::timestamptz, to_jsonb(t), rev_contenuto('preventivo', to_jsonb(t))
  from preventivi t
), passi as (
  select *, lag(rev_impronta(c)) over w as prima
  from snap where doc_id in (select id::text from preventivi)
  window w as (partition by doc_id order by visto)
), versioni as (
  select *, row_number() over (partition by doc_id order by visto) - 1 as pos,
            count(*)     over (partition by doc_id) - 1 as ultima
  from passi where prima is null or prima is distinct from rev_impronta(c)
)
insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, origine, creato_il)
select 'preventivo', v.doc_id, v.riga->>'numero',
       (greatest(coalesce(t.rev, 0), v.ultima) - v.ultima + v.pos)::int, v.c,
       case when v.pos = v.ultima then 'iniziale' else 'backup' end,
       coalesce((v.riga->>'aggiornato_il')::timestamptz, (v.riga->>'creato_il')::timestamptz, now())
from versioni v join preventivi t on t.id::text = v.doc_id
where not exists (select 1 from documenti_revisioni d where d.entita = 'preventivo' and d.doc_id = v.doc_id);

insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, origine, creato_il)
select 'consuntivo', t.id::text, t.numero, coalesce(t.rev, 0), rev_contenuto('consuntivo', to_jsonb(t)), 'iniziale',
       coalesce(t.aggiornato_il, t.creato_il, now())
from consuntivi t
where not exists (select 1 from documenti_revisioni d where d.entita = 'consuntivo' and d.doc_id = t.id::text);

insert into documenti_revisioni(entita, doc_id, numero, rev, contenuto, origine, creato_il)
select 'documento', t.id::text, t.numero, coalesce(t.rev, 0), rev_contenuto('documento', to_jsonb(t)), 'iniziale',
       coalesce(t.aggiornato_il, t.creato_il, now())
from documenti_aziendali t
where not exists (select 1 from documenti_revisioni d where d.entita = 'documento' and d.doc_id = t.id::text);

-- il numero mostrato nelle app = ultima revisione conservata
update preventivi t set rev = d.m
from (select doc_id, max(rev) m from documenti_revisioni where entita = 'preventivo' group by 1) d
where d.doc_id = t.id::text and t.rev is distinct from d.m;

-- ── Da qui in poi registra il database (zz = dopo l'assegnazione del numero) ──
drop trigger if exists trg_zz_revisione on public.preventivi;
create trigger trg_zz_revisione before insert or update on public.preventivi
  for each row execute function public.trg_revisione_documento('preventivo');
drop trigger if exists trg_zz_revisione on public.consuntivi;
create trigger trg_zz_revisione before insert or update on public.consuntivi
  for each row execute function public.trg_revisione_documento('consuntivo');
drop trigger if exists trg_zz_revisione on public.documenti_aziendali;
create trigger trg_zz_revisione before insert or update on public.documenti_aziendali
  for each row execute function public.trg_revisione_documento('documento');

commit;
