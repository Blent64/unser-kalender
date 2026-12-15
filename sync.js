'use strict';
// Verbindung zu Supabase: Anmeldung, gemeinsamer Haushalt, Termine & Kalender, Echtzeit.
// Ohne Zugangsdaten in config.js läuft die App nur lokal auf dem Gerät.
window.Cloud = (() => {
  const cfg = window.KALENDER_CONFIG || {};
  const aktiv = !!(cfg.url && cfg.key && window.supabase);
  const client = aktiv ? window.supabase.createClient(cfg.url, cfg.key) : null;
  let nutzer = null;
  let haushalt = null;     // { id, code }
  let mitglieder = [];     // [{ user_id, name }]
  let beiAenderung = null; // wird aufgerufen, wenn das andere Handy etwas geändert hat
  let kanal = null, timer = null;

  // ---- Umrechnung Datenbank <-> App ----
  const terminAusDb = r => ({ id: r.id, kalender: r.kalender_id, titel: r.titel, ort: r.ort, ganztaegig: r.ganztaegig,
    start: r.start, ende: r.ende, wiederholung: r.wiederholung, wdhEnde: r.wdh_ende, notiz: r.notiz, geaendertVon: r.geaendert_von });
  const terminInDb = t => ({ id: t.id, kalender_id: t.kalender, titel: t.titel, ort: t.ort || '', ganztaegig: !!t.ganztaegig,
    start: t.start, ende: t.ende, wiederholung: t.wiederholung || 'keine', wdh_ende: t.wdhEnde || '', notiz: t.notiz || '',
    geaendert_am: new Date().toISOString(), geaendert_von: nutzer && nutzer.id });
  const kalenderAusDb = r => ({ id: r.id, name: r.name, farbe: r.privat ? '#ff3b30' : r.farbe, privat: r.privat, besitzer: r.besitzer });

  function pruefe({ data, error }) {
    if (error) throw new Error(error.message);
    return data;
  }

  async function start() {
    if (!aktiv) return null;
    const { data } = await client.auth.getSession();
    nutzer = data.session ? data.session.user : null;
    client.auth.onAuthStateChange((_ev, s) => { nutzer = s ? s.user : null; });
    return nutzer;
  }

  async function anmelden(email, passwort) {
    const { data, error } = await client.auth.signInWithPassword({ email, password: passwort });
    if (error) return error.message.includes('Invalid login') ? 'E-Mail oder Passwort stimmt nicht.' : error.message;
    nutzer = data.user;
    return null;
  }
  async function registrieren(email, passwort) {
    const { data, error } = await client.auth.signUp({ email, password: passwort });
    if (error) return error.message.includes('already registered') ? 'Diese E-Mail ist schon registriert – bitte anmelden.' : error.message;
    if (!data.session) return 'Bitte bestätige zuerst den Link in der E-Mail von Supabase und melde dich dann an.';
    nutzer = data.user;
    return null;
  }
  async function abmelden() {
    if (kanal) { client.removeChannel(kanal); kanal = null; }
    await client.auth.signOut();
    nutzer = null; haushalt = null; mitglieder = [];
  }

  // Liefert true, wenn der Nutzer schon in einem gemeinsamen Kalender ist
  async function ladeHaushalt() {
    mitglieder = pruefe(await client.from('mitglieder').select('haushalt_id, user_id, name'));
    const eigen = mitglieder.find(m => m.user_id === nutzer.id);
    if (!eigen) { haushalt = null; return false; }
    mitglieder = mitglieder.filter(m => m.haushalt_id === eigen.haushalt_id);
    haushalt = pruefe(await client.from('haushalte').select('id, code').eq('id', eigen.haushalt_id).single());
    return true;
  }
  async function haushaltErstellen(name) {
    pruefe(await client.rpc('haushalt_erstellen', { p_name: name }));
    return ladeHaushalt();
  }
  async function haushaltBeitreten(code, name) {
    pruefe(await client.rpc('haushalt_beitreten', { p_code: code, p_name: name }));
    return ladeHaushalt();
  }

  async function ladeAlles() {
    const kal = pruefe(await client.from('kalender').select('*').order('erstellt_am'));
    const ter = pruefe(await client.from('termine').select('*'));
    return { kalender: kal.map(kalenderAusDb), termine: ter.map(terminAusDb) };
  }

  // Echtzeit: Bei jeder Änderung (auch vom anderen Handy) alles neu laden
  function beobachten(fn) {
    beiAenderung = fn;
    if (kanal) client.removeChannel(kanal);
    const melden = () => { clearTimeout(timer); timer = setTimeout(() => beiAenderung && beiAenderung(), 400); };
    kanal = client.channel('kalender-' + haushalt.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'termine' }, melden)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kalender' }, melden)
      .subscribe();
    // iPhone trennt die Verbindung im Hintergrund – beim Zurückkommen neu laden
    document.addEventListener('visibilitychange', () => { if (!document.hidden && nutzer && haushalt) melden(); });
    window.addEventListener('online', melden);
  }

  return {
    aktiv,
    get nutzer() { return nutzer; },
    get haushalt() { return haushalt; },
    get mitglieder() { return mitglieder; },
    start, anmelden, registrieren, abmelden,
    ladeHaushalt, haushaltErstellen, haushaltBeitreten, ladeAlles, beobachten,
    terminSpeichern: async t => pruefe(await client.from('termine').upsert(terminInDb(t))),
    terminLoeschen: async id => pruefe(await client.from('termine').delete().eq('id', id)),
    kalenderAnlegen: async k => pruefe(await client.from('kalender').insert({ id: k.id, haushalt_id: haushalt.id, name: k.name, farbe: k.farbe, privat: k.privat })),
    kalenderAendern: async k => pruefe(await client.from('kalender').update({ name: k.name, farbe: k.farbe, privat: k.privat }).eq('id', k.id)),
    kalenderLoeschen: async id => pruefe(await client.from('kalender').delete().eq('id', id)),
  };
})();
