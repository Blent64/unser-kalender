'use strict';

/* ================= Daten ================= */
const SPEICHER = 'kalender.v1';
const FARBEN = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e'];
const ROT = FARBEN[0]; // fest für private Kalender („Nur für mich“)

function ladeDaten() {
  try {
    const d = JSON.parse(localStorage.getItem(SPEICHER));
    if (d && d.kalender && d.termine) return d;
  } catch (e) { /* neu anlegen */ }
  return {
    kalender: [
      { id: neueId(), name: 'Gemeinsam', farbe: '#007aff', privat: false, sichtbar: true },
      { id: neueId(), name: 'Ich', farbe: '#34c759', privat: false, sichtbar: true },
      { id: neueId(), name: 'Privat', farbe: ROT, privat: true, sichtbar: true }
    ],
    termine: []
  };
}
const CACHE = 'kalender.cloud.v1';     // letzte Daten vom Server (zum Anzeigen ohne Netz)
const SICHTBAR = 'kalender.sichtbar';  // welche Kalender auf DIESEM Gerät ausgeblendet sind
const cloud = window.Cloud && window.Cloud.aktiv;

function speichern() {
  if (cloud) {
    localStorage.setItem(CACHE, JSON.stringify(daten));
    const aus = {};
    daten.kalender.forEach(k => { if (!k.sichtbar) aus[k.id] = true; });
    localStorage.setItem(SICHTBAR, JSON.stringify(aus));
  } else localStorage.setItem(SPEICHER, JSON.stringify(daten));
}
function neueId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}
// Server-Daten übernehmen, eigene Ein-/Ausblendung beibehalten
function uebernehme(d) {
  let aus = {};
  try { aus = JSON.parse(localStorage.getItem(SICHTBAR)) || {}; } catch (e) { /* leer */ }
  d.kalender.forEach(k => k.sichtbar = !aus[k.id]);
  daten = d;
  speichern();
}

let daten = { kalender: [], termine: [] };
if (cloud) { try { const c = JSON.parse(localStorage.getItem(CACHE)); if (c && c.kalender) daten = c; } catch (e) { /* leer */ } }
else daten = ladeDaten();
const kal = id => daten.kalender.find(k => k.id === id) || daten.kalender[0];

// Änderung an den Server schicken; bei Fehler Hinweis und Stand vom Server neu laden
async function anServer(fn) {
  if (!cloud) return;
  offeneSpeicherungen++; aenderungsZaehler++;
  try { await fn(); }
  catch (e) { alert('Konnte nicht gespeichert werden (keine Verbindung?).\n' + e.message); }
  finally { offeneSpeicherungen--; }
  await neuLadenVomServer();
}
let offeneSpeicherungen = 0, aenderungsZaehler = 0;
const blattOffen = () => !!document.querySelector('.blatt-huelle:not([hidden])');

// Liefert false, wenn der Server nicht erreichbar war
async function neuLadenVomServer() {
  // Nicht mitten im Bearbeiten oder Speichern austauschen - die Minutenprüfung holt es nach
  if (!cloud || !Cloud.haushalt || offeneSpeicherungen || blattOffen()) return true;
  const zaehler = aenderungsZaehler;
  try {
    const neu = await Cloud.ladeAlles();
    if (zaehler !== aenderungsZaehler || blattOffen() || !Cloud.haushalt) return true;
    const vorher = JSON.stringify(daten);
    uebernehme(neu);
    if (JSON.stringify(daten) !== vorher) allesNeu();
    return true;
  } catch (e) { return false; } // offline: Cache bleibt
}

/* ================= Datums-Helfer ================= */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function parse(s) {
  const [dat, zeit] = s.split('T');
  const [y, m, t] = dat.split('-').map(Number);
  const [h, mi] = (zeit || '00:00').split(':').map(Number);
  return new Date(y, m - 1, t, h, mi);
}
const tagesBeginn = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plusTage = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
const gleicherTag = (a, b) => ymd(a) === ymd(b);
const wochentagMo = d => (d.getDay() + 6) % 7; // Mo=0 … So=6
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WT_KURZ = ['M', 'D', 'M', 'D', 'F', 'S', 'S'];
const fmtLang = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function hexRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ================= Wiederholungen ================= */
// Liefert alle Vorkommen im Bereich [von, bis)
function vorkommen(von, bis) {
  const liste = [];
  for (const e of daten.termine) {
    const k = daten.kalender.find(x => x.id === e.kalender);
    if (!k || !k.sichtbar) continue;
    const s = parse(e.start);
    const en = e.ganztaegig ? plusTage(parse(e.ende), 1) : parse(e.ende);
    const dauer = Math.max(en - s, e.ganztaegig ? 0 : 0);
    const grenze = e.wdhEnde ? plusTage(parse(e.wdhEnde), 1) : null;
    const nimm = (a) => {
      const b = new Date(a.getTime() + dauer);
      if (a < bis && b > von && (!grenze || a < grenze)) liste.push({ e, k, start: a, ende: b });
    };
    const w = e.wiederholung || 'keine';
    if (w === 'keine') { nimm(s); continue; }
    if (w === 'taeglich' || w === 'woechentlich' || w === 'zweiwoechentlich') {
      const schritt = w === 'taeglich' ? 1 : w === 'woechentlich' ? 7 : 14;
      const tageDiff = Math.floor((von - s - dauer) / 864e5);
      let i = Math.max(0, Math.floor(tageDiff / schritt));
      for (let n = 0; n < 1000; n++, i++) {
        const a = plusTage(s, i * schritt);
        if (a >= bis || (grenze && a >= grenze)) break;
        nimm(a);
      }
      continue;
    }
    // monatlich / jährlich
    for (let i = 0; i < 1200; i++) {
      const a = w === 'monatlich'
        ? new Date(s.getFullYear(), s.getMonth() + i, s.getDate(), s.getHours(), s.getMinutes())
        : new Date(s.getFullYear() + i, s.getMonth(), s.getDate(), s.getHours(), s.getMinutes());
      if (a >= bis || (grenze && a >= grenze)) break;
      if (a.getDate() !== s.getDate()) continue; // z. B. 31. im Februar überspringen
      nimm(a);
    }
  }
  return liste.sort((a, b) => a.start - b.start);
}

/* ================= Zustand & Navigation ================= */
const zustand = { ansicht: 'monat', tag: tagesBeginn(new Date()), monat: null };
const $ = id => document.getElementById(id);

// Die Kopfleiste ist fest verankert; ihre Höhe hängt von der Ansicht ab
const messeKopf = () => document.documentElement.style.setProperty('--kopf', $('kopf').offsetHeight + 'px');
new ResizeObserver(messeKopf).observe($('kopf'));

function zeige(ansicht, opt = {}) {
  zustand.ansicht = ansicht;
  for (const a of ['jahr', 'monat', 'tag']) $('ansicht-' + a).classList.toggle('aktiv', a === ansicht);
  const zur = $('zurueck');
  zur.classList.toggle('sichtbar', ansicht !== 'jahr');
  if (ansicht === 'jahr') { renderJahr(opt.jahr); }
  if (ansicht === 'monat') { renderMonat(opt.monat || zustand.monat || zustand.tag); }
  if (ansicht === 'tag') { renderTag(); }
  aktualisiereKopf();
}

function aktualisiereKopf() {
  const extra = $('kopf-extra');
  if (zustand.ansicht === 'jahr') {
    $('zurueck-text').textContent = '';
    extra.innerHTML = '';
  } else if (zustand.ansicht === 'monat') {
    $('zurueck-text').textContent = sichtbarerMonat().getFullYear();
    extra.innerHTML = '<div class="wochentage">' + WT_KURZ.map((w, i) => `<span class="${i > 4 ? 'we' : ''}">${w}</span>`).join('') + '</div>';
  } else {
    $('zurueck-text').textContent = MONATE[zustand.tag.getMonth()];
    renderWochenStreifen();
  }
  messeKopf();
}

$('zurueck').onclick = () => {
  if (zustand.ansicht === 'tag') zeige('monat', { monat: zustand.tag });
  else if (zustand.ansicht === 'monat') zeige('jahr', { jahr: sichtbarerMonat().getFullYear() });
};
$('heute').onclick = () => {
  const h = tagesBeginn(new Date());
  zustand.tag = h;
  if (zustand.ansicht === 'tag') renderTag(), aktualisiereKopf();
  else if (zustand.ansicht === 'monat') renderMonat(h, true);
  else renderJahr(h.getFullYear(), true);
};

/* ================= Jahresansicht ================= */
let jahresBereich = null; // { von, bis } - wächst beim Scrollen in beide Richtungen

function jahreHtml(von, bis) {
  const heute = new Date();
  let html = '';
  for (let j = von; j <= bis; j++) {
    html += `<div class="jahr" data-jahr="${j}"><h1 class="${j === heute.getFullYear() ? 'aktuell' : ''}">${j}</h1><div class="jahr-raster">`;
    for (let m = 0; m < 12; m++) {
      html += `<div class="mini" data-j="${j}" data-m="${m}"><h3>${MONATE[m].slice(0, 3)}</h3><div class="mini-raster">`;
      const erster = new Date(j, m, 1);
      for (let i = 0; i < wochentagMo(erster); i++) html += '<span></span>';
      const tage = new Date(j, m + 1, 0).getDate();
      for (let t = 1; t <= tage; t++) {
        const istHeute = j === heute.getFullYear() && m === heute.getMonth() && t === heute.getDate();
        html += `<span class="${istHeute ? 'heute' : ''}">${t}</span>`;
      }
      html += '</div></div>';
    }
    html += '</div></div>';
  }
  return html;
}

function renderJahr(jahr = zustand.tag.getFullYear(), sanft = false) {
  const box = $('ansicht-jahr');
  jahresBereich = { von: jahr - 3, bis: jahr + 3 };
  box.innerHTML = jahreHtml(jahresBereich.von, jahresBereich.bis);
  box.scrollTo({ top: box.querySelector(`[data-jahr="${jahr}"]`).offsetTop, behavior: sanft ? 'smooth' : 'auto' });
}

$('ansicht-jahr').addEventListener('scroll', () => {
  const box = $('ansicht-jahr');
  if (zustand.ansicht !== 'jahr' || !jahresBereich) return;
  if (box.scrollTop < 800) {
    const vorher = box.scrollHeight;
    box.insertAdjacentHTML('afterbegin', jahreHtml(jahresBereich.von - 5, jahresBereich.von - 1));
    box.scrollTop += box.scrollHeight - vorher;
    jahresBereich.von -= 5;
  } else if (box.scrollTop + box.clientHeight > box.scrollHeight - 800) {
    box.insertAdjacentHTML('beforeend', jahreHtml(jahresBereich.bis + 1, jahresBereich.bis + 5));
    jahresBereich.bis += 5;
  }
});

$('ansicht-jahr').addEventListener('click', e => {
  const el = e.target.closest('.mini');
  if (el) zeige('monat', { monat: new Date(+el.dataset.j, +el.dataset.m, 1) });
});

/* ================= Monatsansicht (endlos scrollend) ================= */
let monatsBereich = null; // { von: Date (1. des ersten Monats), anzahl }

function monatHtml(j, m, termineJeTag) {
  const heute = new Date();
  const aktuell = j === heute.getFullYear() && m === heute.getMonth();
  let html = `<div class="monat" data-j="${j}" data-m="${m}"><div class="monat-raster">`;
  const erster = new Date(j, m, 1);
  const leer = wochentagMo(erster);
  // Monatsname steht über der Spalte des 1. Tages (wie beim iPhone)
  html += `<h2 class="${aktuell ? 'aktuell' : ''}" style="grid-column:${Math.min(leer, 4) + 1}/-1">${MONATE[m]}</h2>`;
  for (let i = 0; i < leer; i++) html += '<div class="tag-zelle leer"></div>';
  const tage = new Date(j, m + 1, 0).getDate();
  for (let t = 1; t <= tage; t++) {
    const d = new Date(j, m, t);
    const key = ymd(d);
    const eintraege = termineJeTag[key] || [];
    const kl = ['tag-zelle'];
    if (gleicherTag(d, heute)) kl.push('heute');
    if (wochentagMo(d) > 4) kl.push('we');
    html += `<div class="${kl.join(' ')}" data-tag="${key}"><span class="nr">${t}</span>${eintraegeHtml(eintraege)}</div>`;
  }
  return html + '</div></div>';
}

// Titel direkt in der Tageszelle: wenige Termine duerfen mehrere Zeilen nutzen, ab 5 steht unten "+N"
function eintraegeHtml(liste) {
  if (!liste.length) return '';
  const zeigen = liste.length > 4 ? 3 : liste.length;
  const zeilen = liste.length === 1 ? 4 : liste.length === 2 ? 2 : 1;
  return `<div class="eintraege z${zeilen}">` + liste.slice(0, zeigen).map(v =>
    `<span style="background:${hexRgba(v.k.farbe, .28)};border-color:${v.k.farbe}">${esc(v.e.titel)}</span>`).join('') +
    (liste.length > zeigen ? `<em>+${liste.length - zeigen}</em>` : '') + '</div>';
}

function termineFuer(von, bis) {
  const p = {};
  for (const v of vorkommen(von, bis)) {
    let d = tagesBeginn(v.start);
    const letzter = v.e.ganztaegig ? plusTage(v.ende, -1) : new Date(v.ende - 1);
    for (let n = 0; d <= letzter && n < 400; n++, d = plusTage(d, 1)) {
      const key = ymd(d);
      (p[key] = p[key] || []);
      p[key].push(v);
    }
  }
  return p;
}

function monateHtml(von, anzahl) {
  const bis = new Date(von.getFullYear(), von.getMonth() + anzahl, 1);
  const termine = termineFuer(von, bis);
  let html = '';
  for (let i = 0; i < anzahl; i++) {
    const d = new Date(von.getFullYear(), von.getMonth() + i, 1);
    html += monatHtml(d.getFullYear(), d.getMonth(), termine);
  }
  return html;
}

function renderMonat(ziel, sanft = false) {
  const box = $('ansicht-monat');
  const z = new Date(ziel.getFullYear(), ziel.getMonth(), 1);
  monatsBereich = { von: new Date(z.getFullYear(), z.getMonth() - 12, 1), anzahl: 36 };
  box.innerHTML = monateHtml(monatsBereich.von, monatsBereich.anzahl);
  const el = box.querySelector(`.monat[data-j="${z.getFullYear()}"][data-m="${z.getMonth()}"]`);
  box.scrollTo({ top: el.offsetTop - 4, behavior: sanft ? 'smooth' : 'auto' });
  zustand.monat = z;
}

function sichtbarerMonat() {
  const box = $('ansicht-monat');
  const top = box.scrollTop + 40;
  let gefunden = null;
  for (const el of box.querySelectorAll('.monat')) {
    if (el.offsetTop <= top) gefunden = el; else break;
  }
  return gefunden ? new Date(+gefunden.dataset.j, +gefunden.dataset.m, 1) : (zustand.monat || zustand.tag);
}

$('ansicht-monat').addEventListener('scroll', () => {
  const box = $('ansicht-monat');
  if (zustand.ansicht !== 'monat') return;
  // Nachladen oben/unten
  if (box.scrollTop < 600) {
    const neuVon = new Date(monatsBereich.von.getFullYear(), monatsBereich.von.getMonth() - 12, 1);
    const hoeheVorher = box.scrollHeight;
    box.insertAdjacentHTML('afterbegin', monateHtml(neuVon, 12));
    box.scrollTop += box.scrollHeight - hoeheVorher;
    monatsBereich = { von: neuVon, anzahl: monatsBereich.anzahl + 12 };
  } else if (box.scrollTop + box.clientHeight > box.scrollHeight - 600) {
    const neuVon = new Date(monatsBereich.von.getFullYear(), monatsBereich.von.getMonth() + monatsBereich.anzahl, 1);
    box.insertAdjacentHTML('beforeend', monateHtml(neuVon, 12));
    monatsBereich.anzahl += 12;
  }
  zustand.monat = sichtbarerMonat();
  $('zurueck-text').textContent = zustand.monat.getFullYear();
});

$('ansicht-monat').addEventListener('click', e => {
  const zelle = e.target.closest('.tag-zelle[data-tag]');
  if (!zelle) return;
  zustand.tag = parse(zelle.dataset.tag);
  zeige('tag');
});

/* ================= Tagesansicht ================= */
function renderWochenStreifen() {
  const mo = plusTage(zustand.tag, -wochentagMo(zustand.tag));
  const heute = new Date();
  let html = '<div class="wochen-streifen" id="streifen">';
  for (let i = 0; i < 7; i++) html += `<span class="wt ${i > 4 ? 'we' : ''}">${WT_KURZ[i]}</span>`;
  for (let i = 0; i < 7; i++) {
    const d = plusTage(mo, i);
    const kl = [];
    if (gleicherTag(d, heute)) kl.push('heute');
    if (gleicherTag(d, zustand.tag)) kl.push('gewaehlt');
    html += `<button class="${kl.join(' ')}" data-tag="${ymd(d)}">${d.getDate()}</button>`;
  }
  html += `</div><div class="tag-datum">${fmtLang.format(zustand.tag)}</div>`;
  $('kopf-extra').innerHTML = html;
  $('streifen').querySelectorAll('button').forEach(b => b.onclick = () => { zustand.tag = parse(b.dataset.tag); renderTag(); aktualisiereKopf(); });
  wischen($('streifen'), r => { zustand.tag = plusTage(zustand.tag, 7 * r); renderTag(); aktualisiereKopf(); });
}

let tagScrollGesetzt = false;
function renderTag() {
  const von = zustand.tag, bis = plusTage(von, 1);
  const liste = vorkommen(von, bis);
  const ganz = liste.filter(v => v.e.ganztaegig);
  const zeit = liste.filter(v => !v.e.ganztaegig);

  $('ganztags').innerHTML = ganz.map(v =>
    `<div class="ganz" data-id="${v.e.id}" style="background:${hexRgba(v.k.farbe, .22)};color:${v.k.farbe}">${esc(v.e.titel)}</div>`).join('');

  // Überlappende Termine nebeneinander anordnen
  const bloecke = zeit.map(v => {
    const a = Math.max(0, (v.start - von) / 6e4);
    const b = Math.min(1440, (v.ende - von) / 6e4);
    return { v, a, b: Math.max(b, a + 20), spalte: 0, spalten: 1 };
  });
  let gruppe = [], gruppeEnde = -1;
  const schliesse = () => { const n = Math.max(0, ...gruppe.map(x => x.spalte)) + 1; gruppe.forEach(x => x.spalten = n); gruppe = []; };
  for (const bl of bloecke) {
    if (bl.a >= gruppeEnde && gruppe.length) schliesse();
    const belegt = gruppe.filter(x => x.b > bl.a).map(x => x.spalte);
    while (belegt.includes(bl.spalte)) bl.spalte++;
    gruppe.push(bl);
    gruppeEnde = Math.max(gruppeEnde, bl.b);
  }
  if (gruppe.length) schliesse();

  const sh = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stunde'));
  let html = '<div class="stunden">';
  for (let h = 0; h <= 24; h++) html += `<div class="stunde" style="top:${h * sh}px"><span>${pad(h % 24)}:00</span></div>`;
  html += '<div class="termine">';
  for (const bl of bloecke) {
    const f = bl.v.k.farbe;
    const breite = 100 / bl.spalten;
    const zeitText = `${hm(bl.v.start)} – ${hm(bl.v.ende)}`;
    html += `<div class="termin" data-id="${bl.v.e.id}" style="top:${bl.a / 60 * sh}px;height:${(bl.b - bl.a) / 60 * sh - 2}px;left:calc(${bl.spalte * breite}% + 1px);width:calc(${breite}% - 2px);background:${hexRgba(f, .2)};border-color:${f};color:${f}">
      <b style="color:var(--text)">${esc(bl.v.e.titel)}</b>${bl.v.e.ort ? `<small style="color:var(--text)">${esc(bl.v.e.ort)}</small><br>` : ''}<small>${zeitText}</small></div>`;
  }
  html += '</div>';
  const jetzt = new Date();
  if (gleicherTag(jetzt, von)) html += `<div class="jetzt" style="top:${(jetzt.getHours() * 60 + jetzt.getMinutes()) / 60 * sh}px"></div>`;
  html += '</div>';
  const zl = $('zeitleiste');
  zl.innerHTML = html;
  if (!tagScrollGesetzt) {
    const start = zeit.length ? Math.min(zeit[0].start.getHours(), 8) : (gleicherTag(jetzt, von) ? jetzt.getHours() - 1 : 7);
    zl.scrollTop = Math.max(0, start) * sh;
    tagScrollGesetzt = true;
  }
}

$('ansicht-tag').addEventListener('click', e => {
  const t = e.target.closest('[data-id]');
  if (t) return oeffneTermin(daten.termine.find(x => x.id === t.dataset.id));
  const st = e.target.closest('.stunden');
  if (st) {
    // Tippen auf freie Stelle: neuer Termin zur vollen Stunde
    const sh = st.offsetHeight / 24;
    const y = e.clientY - st.getBoundingClientRect().top;
    const h = Math.min(23, Math.max(0, Math.floor(y / sh)));
    neuerTermin(new Date(zustand.tag.getFullYear(), zustand.tag.getMonth(), zustand.tag.getDate(), h));
  }
});

wischen($('zeitleiste'), r => { zustand.tag = plusTage(zustand.tag, r); renderTag(); aktualisiereKopf(); });

// Seitliches Wischen erkennen (r = +1 nach links gewischt / -1 nach rechts)
function wischen(el, fn) {
  let x0 = null, y0 = 0;
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) fn(dx < 0 ? 1 : -1);
  });
}

// Tastatur am PC: Pfeiltasten im Tag
document.addEventListener('keydown', e => {
  if (document.querySelector('.blatt-huelle:not([hidden])')) {
    if (e.key === 'Escape') schliesseBlaetter();
    return;
  }
  if (zustand.ansicht === 'tag' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    zustand.tag = plusTage(zustand.tag, e.key === 'ArrowRight' ? 1 : -1);
    renderTag(); aktualisiereKopf();
  }
});

/* ================= Ereignis-Blatt ================= */
const form = $('ereignis-form');
let bearbeitet = null;

function fuelleKalenderAuswahl(gewaehlt) {
  $('kalender-auswahl').innerHTML = daten.kalender.map(k =>
    `<option value="${k.id}" ${k.id === gewaehlt ? 'selected' : ''}>${k.privat ? '🔒 ' : ''}${esc(k.name)}</option>`).join('');
}

function neuerTermin(start) {
  if (!daten.kalender.length) return alert('Bitte zuerst einen Kalender anlegen (unten rechts „Kalender“).');
  if (!start) {
    const j = new Date();
    const basis = zustand.ansicht === 'tag' ? zustand.tag : tagesBeginn(j);
    start = new Date(basis.getFullYear(), basis.getMonth(), basis.getDate(), j.getHours() + 1);
  }
  const ende = new Date(start.getTime() + 36e5);
  oeffneTermin({ titel: '', ort: '', ganztaegig: false, start: `${ymd(start)}T${hm(start)}`, ende: `${ymd(ende)}T${hm(ende)}`,
    wiederholung: 'keine', wdhEnde: '', kalender: (daten.kalender.find(k => k.sichtbar) || daten.kalender[0]).id, notiz: '' }, true);
}

function oeffneTermin(t, neu = false) {
  bearbeitet = neu ? null : t;
  $('ereignis-titel').textContent = neu ? 'Neues Ereignis' : 'Ereignis bearbeiten';
  $('ereignis-speichern').textContent = neu ? 'Hinzufügen' : 'Fertig';
  $('loeschen-gruppe').hidden = neu;
  form.titel.value = t.titel;
  form.ort.value = t.ort || '';
  form.ganztaegig.checked = !!t.ganztaegig;
  const [sd, sz] = t.start.split('T'), [ed, ez] = t.ende.split('T');
  form.startDatum.value = sd; form.startZeit.value = sz || '09:00';
  form.endeDatum.value = ed; form.endeZeit.value = ez || '10:00';
  form.wiederholung.value = t.wiederholung || 'keine';
  form.wdhEnde.value = t.wdhEnde || '';
  fuelleKalenderAuswahl(t.kalender);
  form.notiz.value = t.notiz || '';
  aktualisiereFormular();
  $('blatt-ereignis').hidden = false;
  if (neu) setTimeout(() => form.titel.focus(), 300);
}

function aktualisiereFormular() {
  form.querySelectorAll('.nur-zeit').forEach(i => i.hidden = form.ganztaegig.checked);
  $('wdh-ende-zeile').hidden = form.wiederholung.value === 'keine';
}
form.ganztaegig.onchange = aktualisiereFormular;
form.wiederholung.onchange = aktualisiereFormular;

// Beginn verschoben -> Ende mitschieben (Dauer bleibt gleich)
let alterStart = null;
[form.startDatum, form.startZeit].forEach(i => {
  i.addEventListener('focus', () => alterStart = parse(`${form.startDatum.value}T${form.startZeit.value || '00:00'}`));
  i.addEventListener('change', () => {
    const neuS = parse(`${form.startDatum.value}T${form.startZeit.value || '00:00'}`);
    const altE = parse(`${form.endeDatum.value}T${form.endeZeit.value || '00:00'}`);
    if (alterStart && !isNaN(neuS)) {
      const e = new Date(altE.getTime() + (neuS - alterStart));
      form.endeDatum.value = ymd(e); form.endeZeit.value = hm(e);
    }
    alterStart = neuS;
  });
});

form.onsubmit = ev => {
  ev.preventDefault();
  const g = form.ganztaegig.checked;
  const start = g ? form.startDatum.value : `${form.startDatum.value}T${form.startZeit.value}`;
  let ende = g ? form.endeDatum.value : `${form.endeDatum.value}T${form.endeZeit.value}`;
  if (parse(ende) < parse(start)) ende = start;
  const werte = {
    titel: form.titel.value.trim() || 'Neues Ereignis', ort: form.ort.value.trim(), ganztaegig: g, start, ende,
    wiederholung: form.wiederholung.value, wdhEnde: form.wiederholung.value === 'keine' ? '' : form.wdhEnde.value,
    kalender: form.kalender.value, notiz: form.notiz.value.trim()
  };
  let t = bearbeitet;
  if (t) Object.assign(t, werte);
  else daten.termine.push(t = { id: neueId(), ...werte });
  speichern();
  schliesseBlaetter();
  allesNeu();
  anServer(() => Cloud.terminSpeichern(t));
};

$('ereignis-loeschen').onclick = () => {
  const frage = bearbeitet.wiederholung && bearbeitet.wiederholung !== 'keine'
    ? 'Dieses Ereignis wiederholt sich. Alle Termine dieser Serie löschen?' : 'Ereignis wirklich löschen?';
  if (!confirm(frage)) return;
  const id = bearbeitet.id;
  daten.termine = daten.termine.filter(t => t !== bearbeitet);
  speichern();
  schliesseBlaetter();
  allesNeu();
  anServer(() => Cloud.terminLoeschen(id));
};

$('neu').onclick = () => neuerTermin();

/* ================= Kalender-Blatt ================= */
function renderKalenderListe() {
  $('kalender-liste').innerHTML = daten.kalender.map(k => `
    <div class="kal-zeile" data-id="${k.id}">
      <span class="haken" data-sichtbar style="border-color:${k.farbe};background:${k.sichtbar ? k.farbe : 'transparent'}">${k.sichtbar ? '✓' : ''}</span>
      <span class="name">${esc(k.name)} ${k.privat ? '🔒' : ''}</span>
      <button class="info" data-bearbeiten aria-label="Bearbeiten">ⓘ</button>
    </div>`).join('');
  const konto = $('konto-bereich');
  if (!cloud || !Cloud.haushalt) { konto.hidden = true; return; }
  konto.hidden = false;
  const andere = Cloud.mitglieder.filter(m => m.user_id !== Cloud.nutzer.id).map(m => esc(m.name || 'ohne Namen'));
  $('konto-info').innerHTML = andere.length
    ? `Geteilt mit: <b>${andere.join(', ')}</b>`
    : `Noch niemand dabei. Einladungs-Code für deine Partnerin: <b class="code">${esc(Cloud.haushalt.code)}</b>`;
  $('konto-code').textContent = andere.length ? `Einladungs-Code: ${Cloud.haushalt.code}` : '';
  $('konto-mail').textContent = 'Angemeldet als ' + (Cloud.nutzer.email || '');
}
$('kalender-knopf').onclick = () => {
  renderKalenderListe();
  $('blatt-kalender').hidden = false;
  // Nachsehen, ob inzwischen jemand beigetreten ist
  if (cloud && Cloud.haushalt) Cloud.ladeHaushalt().then(renderKalenderListe).catch(() => { /* offline */ });
};
$('kalender-liste').addEventListener('click', e => {
  const zeile = e.target.closest('.kal-zeile');
  if (!zeile) return;
  const k = kal(zeile.dataset.id);
  if (e.target.closest('[data-bearbeiten]')) return oeffneKalender(k);
  k.sichtbar = !k.sichtbar;
  speichern(); renderKalenderListe(); allesNeu();
});

const kForm = $('kal-form');
let kBearbeitet = null, kFarbe = FARBEN[0];
function oeffneKalender(k) {
  kBearbeitet = k;
  $('kal-form-titel').textContent = k ? 'Kalender bearbeiten' : 'Neuer Kalender';
  kForm.name.value = k ? k.name : '';
  kForm.privat.checked = k ? k.privat : false;
  // Den Kalender des Partners kann man nicht für sich privat machen
  kForm.privat.closest('.gruppe').hidden = !!(cloud && k && Cloud.nutzer && k.besitzer !== Cloud.nutzer.id);
  kFarbe = k ? k.farbe : FARBEN.find(f => f !== ROT && !daten.kalender.some(x => x.farbe === f)) || FARBEN[1];
  $('kal-loeschen-gruppe').hidden = !k || daten.kalender.length < 2;
  renderFarben();
  $('blatt-kal-bearbeiten').hidden = false;
}
function renderFarben() {
  $('farb-auswahl').hidden = kForm.privat.checked; // private Kalender sind immer rot
  $('farb-auswahl').innerHTML = FARBEN.map(f => `<button type="button" class="farbe ${f === kFarbe ? 'gewaehlt' : ''}" style="background:${f}" data-f="${f}"></button>`).join('');
  $('farb-auswahl').querySelectorAll('button').forEach(b => b.onclick = () => { kFarbe = b.dataset.f; renderFarben(); });
}
kForm.privat.addEventListener('change', renderFarben);
$('kalender-neu').onclick = () => oeffneKalender(null);
kForm.onsubmit = ev => {
  ev.preventDefault();
  const werte = { name: kForm.name.value.trim(), privat: kForm.privat.checked, farbe: kForm.privat.checked ? ROT : kFarbe };
  let k = kBearbeitet;
  if (k) Object.assign(k, werte);
  else daten.kalender.push(k = { id: neueId(), sichtbar: true, besitzer: cloud && Cloud.nutzer ? Cloud.nutzer.id : null, ...werte });
  speichern();
  $('blatt-kal-bearbeiten').hidden = true;
  renderKalenderListe(); allesNeu();
  const neu = !kBearbeitet;
  anServer(() => neu ? Cloud.kalenderAnlegen(k) : Cloud.kalenderAendern(k));
};
$('kal-loeschen').onclick = () => {
  const anzahl = daten.termine.filter(t => t.kalender === kBearbeitet.id).length;
  if (!confirm(`Kalender „${kBearbeitet.name}“ löschen?` + (anzahl ? ` Dabei werden auch ${anzahl} Ereignis(se) gelöscht.` : ''))) return;
  daten.termine = daten.termine.filter(t => t.kalender !== kBearbeitet.id);
  const id = kBearbeitet.id;
  daten.kalender = daten.kalender.filter(k => k !== kBearbeitet);
  speichern();
  $('blatt-kal-bearbeiten').hidden = true;
  renderKalenderListe(); allesNeu();
  anServer(() => Cloud.kalenderLoeschen(id));
};

/* ================= Allgemein ================= */
function schliesseBlaetter() {
  // Nur das oberste Blatt schließen
  const offen = [...document.querySelectorAll('.blatt-huelle:not([hidden])')];
  if (offen.length) offen[offen.length - 1].hidden = true;
}
document.querySelectorAll('[data-schliessen]').forEach(b => b.onclick = () => b.closest('.blatt-huelle').hidden = true);
document.querySelectorAll('.blatt-huelle').forEach(h => h.addEventListener('click', e => { if (e.target === h) h.hidden = true; }));

function allesNeu() {
  if (zustand.ansicht === 'monat') {
    const box = $('ansicht-monat'), pos = box.scrollTop;
    box.innerHTML = monateHtml(monatsBereich.von, monatsBereich.anzahl);
    box.scrollTop = pos;
  } else if (zustand.ansicht === 'tag') renderTag();
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Rote Linie „jetzt“ jede Minute aktualisieren
setInterval(() => { if (zustand.ansicht === 'tag' && !document.querySelector('.blatt-huelle:not([hidden])')) renderTag(); }, 60000);

/* ================= Start, Anmeldung, gemeinsamer Kalender ================= */
function zeigeStart(schritt) {
  $('start').hidden = !schritt;
  $('start-login').hidden = schritt !== 'login';
  $('start-haushalt').hidden = schritt !== 'haushalt';
  $('start-fehler').textContent = '';
}
function startFehler(t) { $('start-fehler').textContent = t || ''; }
async function mitSperre(knopf, fn) {
  const alle = $('start').querySelectorAll('button');
  alle.forEach(b => b.disabled = true);
  const text = knopf.textContent; knopf.textContent = 'Bitte warten …';
  try { await fn(); } catch (e) { startFehler(e.message); }
  finally { alle.forEach(b => b.disabled = false); knopf.textContent = text; }
}

async function nachAnmeldung() {
  if (!(await Cloud.ladeHaushalt())) return zeigeStart('haushalt');
  zeigeStart(null);
  await neuLadenVomServer();
  Cloud.beobachten(neuLadenVomServer);
}

function loginKnopf(id) {
  const mail = $('login-mail').value.trim(), pw = $('login-pw').value;
  if (!mail) return startFehler('Bitte gib deine E-Mail ein.');
  if (pw.length < 6) return startFehler('Das Passwort muss mindestens 6 Zeichen haben.');
  mitSperre($(id), async () => {
    const fehler = id === 'registrieren' ? await Cloud.registrieren(mail, pw) : await Cloud.anmelden(mail, pw);
    if (fehler) return startFehler(fehler);
    await nachAnmeldung();
  });
}
$('start-login').onsubmit = e => { e.preventDefault(); loginKnopf('anmelden'); };
$('registrieren').onclick = () => loginKnopf('registrieren');
$('haushalt-neu').onclick = () => {
  const name = $('haushalt-name').value.trim();
  if (!name) return startFehler('Bitte gib deinen Vornamen ein.');
  mitSperre($('haushalt-neu'), async () => { await Cloud.haushaltErstellen(name); await nachAnmeldung(); });
};
$('haushalt-beitreten').onclick = () => {
  const name = $('haushalt-name').value.trim(), code = $('haushalt-code').value.trim();
  if (!name) return startFehler('Bitte gib deinen Vornamen ein.');
  if (!code) return startFehler('Bitte gib den Code ein, den du bekommen hast.');
  mitSperre($('haushalt-beitreten'), async () => { await Cloud.haushaltBeitreten(code, name); await nachAnmeldung(); });
};
$('abmelden').onclick = async () => {
  if (!confirm('Wirklich abmelden?')) return;
  await Cloud.abmelden();
  localStorage.removeItem(CACHE);
  daten = { kalender: [], termine: [] };
  $('blatt-kalender').hidden = true;
  allesNeu();
  zeigeStart('login');
};

/* ================= Immer aktuell bleiben (Termine, Datum, App-Version) ================= */
async function pruefeUpdate() {
  const meta = document.querySelector('meta[name="app-version"]');
  if (!meta || meta.content === 'dev') return;
  try {
    const r = await fetch(location.pathname + '?check=' + Date.now(), { cache: 'no-store' });
    const m = (await r.text()).match(/name="app-version" content="([^"]+)"/);
    if (!m || m[1] === meta.content) return;
    // Nicht mitten im Eintragen, Speichern oder Anmelden neu laden
    if (blattOffen() || offeneSpeicherungen || $('login-pw').value || $('haushalt-name').value) return;
    // Schutz vor Endlosschleife, falls noch die alte Seite ausgeliefert wird
    const [version, zeit] = (sessionStorage.getItem('update') || '').split('|');
    if (version === m[1] && Date.now() - zeit < 120000) return;
    sessionStorage.setItem('update', m[1] + '|' + Date.now());
    location.replace(location.pathname + '?v=' + encodeURIComponent(m[1]));
  } catch (e) { /* offline */ }
}

let angezeigterTag = ymd(new Date());
function pruefeTageswechsel() {
  const heute = ymd(new Date());
  if (heute === angezeigterTag || blattOffen()) return;
  if (ymd(zustand.tag) === angezeigterTag) zustand.tag = tagesBeginn(new Date());
  angezeigterTag = heute;
  if (zustand.ansicht === 'jahr') renderJahr();
  else { allesNeu(); aktualisiereKopf(); }
}

// Holt die Termine neu; false = keine Verbindung
async function aktualisiereDaten() {
  pruefeTageswechsel();
  if (!cloud || !Cloud.nutzer || !$('start').hidden) return true;
  if (Cloud.haushalt) return neuLadenVomServer();
  // App wurde ohne Netz gestartet: Verbindung jetzt nachholen
  try { await nachAnmeldung(); return true; } catch (e) { return false; }
}

function meldung(text) {
  const m = $('meldung');
  m.textContent = text; m.classList.add('da');
  clearTimeout(meldung.timer);
  meldung.timer = setTimeout(() => m.classList.remove('da'), 1800);
}
$('aktualisieren').onclick = async () => {
  const knopf = $('aktualisieren');
  knopf.disabled = true; knopf.classList.add('dreht');
  const ok = await aktualisiereDaten();
  if (ok) await pruefeUpdate();
  knopf.disabled = false; knopf.classList.remove('dreht');
  meldung(ok ? '✓ Alles aktuell' : 'Keine Verbindung');
};

const zurueckInApp = () => { if (!document.hidden) { aktualisiereDaten(); pruefeUpdate(); } };
document.addEventListener('visibilitychange', zurueckInApp);
window.addEventListener('online', zurueckInApp);
setInterval(() => { if (!document.hidden) aktualisiereDaten(); }, 60000);
setInterval(() => { if (!document.hidden) pruefeUpdate(); }, 300000);
pruefeUpdate();

zeige('monat', { monat: zustand.tag });
if (cloud) {
  Cloud.start().then(n => {
    if (!n) return zeigeStart('login');
    nachAnmeldung().catch(() => { /* offline: zwischengespeicherte Termine bleiben sichtbar */ });
  });
}
