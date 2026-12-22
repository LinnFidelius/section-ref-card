/*
 * Section Ref Card – zeigt einen Abschnitt (Section) aus einem normalen Dashboard an.
 * Gedacht für Strategy-Dashboards: Der Abschnitt wird nur im Quell-Dashboard gepflegt.
 *
 * Grundsatz: lieber nichts zeigen als den falschen Abschnitt.
 * Die Quelle trägt eine feste Kennung (Schlüssel „ref_id“ am Abschnitt). Home Assistant behält sie beim
 * Bearbeiten, Verschieben und Duplizieren. Gibt es die Kennung nicht oder mehrfach, erscheint ein Hinweis
 * statt fremder Bedienelemente. Es wird nie nach Nummer oder Ähnlichkeit geraten.
 */
const SRC_VERSION = '0.3.1';
const SRC_STORE = 'section-ref-card:v2:';
const SRC_REPO = 'https://github.com/LinnFidelius/section-ref-card';

/* ---------- Quelle finden (reine Funktionen, ohne Oberfläche) ---------- */

/* Entitäten eines Abschnitts einsammeln, auch aus verschachtelten Karten */
function srcEntities(obj, out = []) {
  if (Array.isArray(obj)) { obj.forEach((x) => srcEntities(x, out)); return out; }
  if (!obj || typeof obj !== 'object') return out;
  const add = (v) => { if (typeof v === 'string' && v.includes('.') && !out.includes(v)) out.push(v); };
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'entity') add(v);
    else if (k === 'entities' && Array.isArray(v)) v.forEach((e) => add(typeof e === 'string' ? e : e?.entity));
    if (v && typeof v === 'object') srcEntities(v, out);
  }
  return out;
}

function srcHeading(obj) {
  if (Array.isArray(obj)) { for (const x of obj) { const h = srcHeading(x); if (h) return h; } return ''; }
  if (!obj || typeof obj !== 'object') return '';
  if (obj.type === 'heading' && typeof obj.heading === 'string') return obj.heading;
  return srcHeading(obj.cards || []);
}

/* Alle Abschnitte eines Dashboards mit ihrem Ort */
function srcAllSections(cfg) {
  const out = [];
  (cfg?.views || []).forEach((view, vi) => (view.sections || []).forEach((sec, si) => out.push({ view, vi, sec, si })));
  return out;
}

/*
 * Ergebnis: { status, hits }
 *   ok         genau ein Treffer
 *   missing    kein Treffer (gelöscht oder in ein anderes Dashboard verschoben)
 *   ambiguous  mehrere Treffer (z. B. duplizierter Abschnitt)
 *   unmarked   Konfiguration ohne Kennung und ohne Merkmal (nur Nummer)
 */
function srcResolve(cfg, c) {
  const all = srcAllSections(cfg);
  let hits;
  if (c.ref) {
    hits = all.filter((x) => x.sec?.ref_id !== undefined && String(x.sec.ref_id) === String(c.ref));
  } else {
    // Konfigurationen aus 0.2.0: alle gemerkten Entitäten müssen vorkommen, und zwar nur in einem Abschnitt
    const anchor = String(c.anchor || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!anchor.length) return { status: 'unmarked', hits: [] };
    hits = all.filter((x) => { const e = srcEntities(x.sec?.cards || []); return anchor.every((a) => e.includes(a)); });
  }
  if (!hits.length) return { status: 'missing', hits };
  return { status: hits.length === 1 ? 'ok' : 'ambiguous', hits };
}

/* Neue Kennung: lesbarer Teil plus Zufall. Der Zufall verhindert, dass ein später neu angelegter
   Abschnitt mit gleichem Namen unbemerkt die Stelle eines gelöschten einnimmt. */
function srcNewId(title, used) {
  const base = String(title || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'abschnitt';
  let id;
  do { id = `${base}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`; } while (used.includes(id));
  return id;
}

function srcFindView(cfg, view) {
  const views = cfg?.views || [];
  if (view === undefined || view === null || view === '') return undefined;
  const s = String(view);
  return views.find((v) => v.path === s) || views.find((v) => v.title === s)
    || (/^\d+$/.test(s) ? views[Number(s) - 1] : undefined);
}

function srcViewName(v, i) { return v.title || v.path || `Ansicht ${i + 1}`; }
function srcPlace(x) { return `Ansicht „${srcViewName(x.view, x.vi)}“, Abschnitt ${x.si + 1}`; }

function srcSectionLabel(sec, hass) {
  const cards = sec?.cards || [];
  const names = srcEntities(cards).slice(0, 3).map((e) => hass?.states?.[e]?.attributes?.friendly_name || e);
  const types = [...new Set(cards.map((c) => String(c.type || '').replace('custom:', '')))].slice(0, 3);
  return { title: srcHeading(cards) || names.join(', ') || types.join(', ') || 'Leerer Abschnitt', sub: `${cards.length} Karte${cards.length === 1 ? '' : 'n'}` };
}

function srcEsc(s) { return String(s ?? '').replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m])); }
function srcYamlStr(s) { return /^[a-z][a-z0-9_-]*$/i.test(s) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(s) ? s : JSON.stringify(String(s)); }

/* ---------- gemeinsame Daten aller Karten auf der Seite ---------- */
const srcDash = new Map();      // url_path ('' = Übersicht) -> Promise der Dashboard-Konfiguration
const srcCards = new Set();     // alle verbundenen Karten
let srcSub = null;              // Abo auf lovelace_updated

function srcLoadDash(hass, dash) {
  const k = dash || '';
  if (!srcDash.has(k)) {
    const p = hass.callWS({ type: 'lovelace/config', url_path: k || null });
    p.catch(() => { if (srcDash.get(k) === p) srcDash.delete(k); });
    srcDash.set(k, p);
  }
  return srcDash.get(k);
}

function srcSubscribe(hass) {
  if (srcSub || !hass?.connection) return;
  srcSub = hass.connection.subscribeEvents((ev) => {
    const k = ev?.data?.url_path || '';
    srcDash.delete(k);
    srcCards.forEach((c) => { if ((c._config?.dashboard || '') === k) c._refresh(); });
  }, 'lovelace_updated').catch(() => { srcSub = null; });
  // Nach einer Unterbrechung (Handy im Standby, Neustart) können Änderungen verpasst worden sein
  hass.connection.addEventListener?.('ready', () => { srcDash.clear(); srcCards.forEach((c) => c._refresh()); });
}

/* ---------- Auswahl Dashboard / Ansicht / Abschnitt (Karteneditor und Einrichtungshilfe) ---------- */
class SrcPicker {
  constructor(root, onPick) {
    this.root = root; this.onPick = onPick; this.sel = {}; this.dashes = null;
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest?.('button'); if (!b || b.disabled) return;
      if (b.dataset.dash !== undefined) this._pickDash(b.dataset.dash);
      else if (b.dataset.view !== undefined) { this.sel = { dashboard: this.sel.dashboard, vi: Number(b.dataset.view) }; this._drop(); }
      else if (b.dataset.sec !== undefined) this._pickSec(Number(b.dataset.sec));
      else if (b.dataset.mark !== undefined) this._mark();
    });
  }

  async open(hass, c) {
    this.hass = hass;
    this.sel = { dashboard: c?.dashboard };
    if (!this.dashes) {
      this.dashes = [{ url_path: '', title: 'Übersicht' }];
      try { this.dashes.push(...await hass.callWS({ type: 'lovelace/dashboards/list' })); } catch (e) { /* nur Übersicht */ }
    }
    await this._loadCfg();
    if (this.cfg && c) {
      const r = srcResolve(this.cfg, c);
      if (r.status === 'ok') { this.sel.vi = r.hits[0].vi; this.sel.si = r.hits[0].si; }
      else { const v = srcFindView(this.cfg, c.view); if (v) this.sel.vi = this.cfg.views.indexOf(v); }
    }
    this.render();
  }

  async _loadCfg() {
    this.cfg = null; this.err = '';
    const d = this.sel.dashboard;
    if (d === undefined) return;
    try {
      const cfg = await srcLoadDash(this.hass, d);
      if (this.sel.dashboard !== d) return;
      if (cfg?.strategy) this.err = 'Dieses Dashboard wird von einer Strategy erzeugt und kann nicht als Quelle dienen.';
      else this.cfg = cfg;
    } catch (e) { this.err = 'Dashboard konnte nicht geladen werden.'; }
  }

  /* Auswahl passt nicht mehr zur bisherigen Ausgabe */
  _drop() { this.msg = ''; this.onPick(null); this.render(); }

  async _pickDash(d) { this.sel = { dashboard: d }; await this._loadCfg(); this._drop(); }

  _cur() { return srcAllSections(this.cfg).find((x) => x.vi === this.sel.vi && x.si === this.sel.si); }
  _ids() { return srcAllSections(this.cfg).map((x) => x.sec?.ref_id).filter((x) => x !== undefined).map(String); }

  _pickSec(si) {
    this.sel.si = si; this.msg = '';
    const id = this._cur()?.sec?.ref_id;
    const unique = id !== undefined && this._ids().filter((x) => x === String(id)).length === 1;
    this.onPick(unique ? { dashboard: this.sel.dashboard, ref: String(id) } : null);
    this.render();
  }

  /* Kennung in das Quell-Dashboard schreiben: nur auf Knopfdruck und nur, wenn der Abschnitt noch unverändert dort steht */
  async _mark() {
    const cur = this._cur(); if (!cur || this.busy) return;
    this.busy = true; this.msg = ''; this.render();
    const dash = this.sel.dashboard;
    const id = srcNewId(srcSectionLabel(cur.sec, this.hass).title, this._ids());
    try {
      const fresh = await this.hass.callWS({ type: 'lovelace/config', url_path: dash || null, force: true });
      const copy = JSON.parse(JSON.stringify(fresh));
      const target = copy.views?.[cur.vi]?.sections?.[cur.si];
      if (!target || JSON.stringify(target) !== JSON.stringify(cur.sec)) {
        srcDash.delete(dash || ''); await this._loadCfg(); delete this.sel.si;
        this.msg = 'Das Quell-Dashboard wurde inzwischen geändert. Bitte den Abschnitt noch einmal auswählen.';
        return;
      }
      target.ref_id = id;
      await this.hass.callWS({ type: 'lovelace/config/save', url_path: dash || null, config: copy });
      srcDash.set(dash || '', Promise.resolve(copy)); this.cfg = copy;
      this.onPick({ dashboard: dash, ref: id });
    } catch (e) {
      this.msg = `Die Kennung konnte nicht gespeichert werden (z. B. bei Dashboards im YAML-Modus). Trage sie am Abschnitt selbst ein: ref_id: ${id}`;
    } finally { this.busy = false; this.render(); }
  }

  render() {
    const s = this.sel; const views = this.cfg?.views || []; const view = views[s.vi];
    let h = '<em>Dashboard</em><div class="chips">'
      + (this.dashes || []).map((x) => `<button data-dash="${srcEsc(x.url_path)}" class="${s.dashboard === x.url_path ? 'sel' : ''}">${srcEsc(x.title)}</button>`).join('') + '</div>';
    if (this.err) h += `<p class="err">${srcEsc(this.err)}</p>`;
    if (this.cfg) h += '<em>Ansicht</em><div class="chips">'
      + views.map((v, i) => `<button data-view="${i}" class="${s.vi === i ? 'sel' : ''}">${srcEsc(srcViewName(v, i))}</button>`).join('') + '</div>';
    if (view) {
      const secs = view.sections || [];
      if (!secs.length) h += '<p class="err">Diese Ansicht hat keine Abschnitte (nur Ansichten vom Typ „Abschnitte“ gehen).</p>';
      else h += '<em>Abschnitt</em><div class="pick">' + secs.map((sec, i) => {
        const l = srcSectionLabel(sec, this.hass);
        return `<button data-sec="${i}" class="${s.si === i ? 'sel' : ''}"><span>${i + 1} · ${srcEsc(l.title)}</span><small>${l.sub}${sec.ref_id !== undefined ? ` · Kennung ${srcEsc(sec.ref_id)}` : ''}</small></button>`;
      }).join('') + '</div>';
    }
    const cur = this.cfg && s.si !== undefined ? this._cur() : null;
    if (cur) {
      const id = cur.sec.ref_id;
      const n = id === undefined ? 0 : this._ids().filter((x) => x === String(id)).length;
      if (n !== 1) h += `<p>${n ? 'Diese Kennung kommt mehrfach vor, vermutlich durch Duplizieren. Der ausgewählte Abschnitt bekommt eine neue, die anderen bleiben unverändert.'
        : 'Der Abschnitt braucht einmalig eine feste Kennung. Damit wird er auch nach dem Verschieben oder Bearbeiten sicher wiedergefunden. Sie wird als Zeile ref_id im Quell-Dashboard gespeichert, sonst ändert sich dort nichts.'}</p>
        <button class="main" data-mark ${this.busy ? 'disabled' : ''}>${n ? 'Neue Kennung vergeben' : 'Kennung vergeben'}</button>`;
    }
    if (this.msg) h += `<p class="err">${srcEsc(this.msg)}</p>`;
    const top = this.root.querySelector('.pick')?.scrollTop || 0;
    this.root.innerHTML = h;
    const p = this.root.querySelector('.pick'); if (p) p.scrollTop = top;
  }
}

const SRC_UI_CSS = `
button{font:inherit;color:inherit;border:0;background:var(--soft);border-radius:12px;padding:8px 10px;cursor:pointer}
button.sel{background:#5B9BD5;color:#000;font-weight:600}
button.main{width:100%;background:#5B9BD5;color:#000;font-weight:600;min-height:40px}
button:disabled{opacity:.5}
em{display:block;font-style:normal;font-size:12px;color:var(--secondary-text-color);margin:12px 0 4px}
.chips{display:flex;flex-wrap:wrap;gap:4px}.chips button{flex:none;padding:8px 12px}
.pick{display:flex;flex-direction:column;gap:4px;max-height:320px;overflow-y:auto}
.pick button{flex:none;text-align:left;display:flex;flex-direction:column}.pick small{font-size:11px;opacity:.75}
p{font-size:12px;color:var(--secondary-text-color);margin:8px 2px}p.err{color:var(--error-color,#FF5B5B)}
`;

/* ---------- die Karte ---------- */
class SectionRefCard extends HTMLElement {
  static getConfigElement() { return document.createElement('section-ref-card-editor'); }
  static getStubConfig() { return {}; }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._items = [];   // [{json, wrap, el, cfg}]
    this._fetched = false;
  }

  setConfig(config) {
    const c = { ...(config || {}) };
    if (this._config && JSON.stringify(this._config) === JSON.stringify(c)) return;
    this._config = c;
    this._key = SRC_STORE + JSON.stringify([c.dashboard || '', c.ref ? String(c.ref) : '', c.ref ? '' : c.anchor || '']);
    this._ensureRoot();
    this._fetched = false; this._sec = null; this._clearCards(); this._note.hidden = true; this._note.innerHTML = '';
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(this._key) || 'null'); } catch (e) { cached = null; }
    if (cached?.sec && this._ready()) {
      // letzten eindeutig zugeordneten Stand sofort zeigen, Höhe vom letzten Mal freihalten
      this._grid.style.minHeight = cached.h ? `${cached.h}px` : '';
      clearTimeout(this._mhT);
      this._mhT = setTimeout(() => { this._grid.style.minHeight = ''; }, 2500);
      this._apply(cached.sec);
    }
    if (this._hass) { this._fetched = true; this._refresh(); }
  }

  _ready() { const c = this._config || {}; return c.dashboard !== undefined && (c.ref !== undefined || c.section !== undefined || c.anchor !== undefined); }

  set hass(h) {
    this._hass = h;
    for (const it of this._items) it.el.hass = h;
    srcSubscribe(h);
    if (!this._fetched && this._config) { this._fetched = true; this._refresh(); }
  }

  connectedCallback() { srcCards.add(this); if (this._fetched) this._refresh(); }
  disconnectedCallback() { srcCards.delete(this); }

  getCardSize() { return Math.max(1, Math.round((this._grid?.offsetHeight || 56) / 64)); }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }
  getLayoutOptions() { return { grid_columns: 'full', grid_rows: 'auto' }; }

  _ensureRoot() {
    if (this._grid) return;
    this.shadowRoot.innerHTML = `<style>
:host{display:block;--soft:rgba(128,128,128,.14)}
.grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-rows:minmax(var(--row-height,56px),auto);gap:var(--row-gap,8px) var(--column-gap,8px);grid-auto-flow:row dense}
.it{grid-column:span 12;min-width:0}
.it>*{height:100%}
.it:has(>[hidden]){display:none}
.note{padding:12px 14px;border-radius:var(--ha-card-border-radius,12px);background:var(--ha-card-background,var(--card-background-color));font-size:14px;color:var(--primary-text-color);border-left:3px solid #FFD966}
.note.setup{border-left-color:#5B9BD5}
.note[hidden]{display:none}
.note b{display:block;margin-bottom:4px}
.note ul{margin:6px 0;padding-left:18px}
.note .again{margin-top:10px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft);border-radius:10px;padding:8px 10px;font-size:12px;margin:10px 0 6px}
${SRC_UI_CSS}</style><div class="grid"></div><div class="note" hidden></div>`;
    this._grid = this.shadowRoot.querySelector('.grid');
    this._note = this.shadowRoot.querySelector('.note');
    this._ro = new ResizeObserver(() => this._saveHeight());
    this._ro.observe(this._grid);
  }

  _clearCards() { this._items.forEach((it) => it.wrap.remove()); this._items = []; }

  async _refresh() {
    const c = this._config;
    if (!this._hass || !c) return;
    if (!this._ready()) { this._renderSetup(); return; }
    let cfg;
    const load = srcLoadDash(this._hass, c.dashboard);
    try { cfg = await load; } catch (e) {
      if (c === this._config && !this._sec) this._showNote('Quelle nicht erreichbar', 'Das Quell-Dashboard konnte nicht geladen werden.');
      return;
    }
    if (c !== this._config) return;                                                   // inzwischen andere Konfiguration
    const now = srcDash.get(c.dashboard || '');
    if (now && now !== load) { this._refresh(); return; }                             // inzwischen neuerer Stand unterwegs
    if (cfg?.strategy) { this._fail('Quelle ungeeignet', 'Das Quell-Dashboard wird selbst von einer Strategy erzeugt.'); return; }
    const r = srcResolve(cfg, c);
    if (r.status === 'missing') {
      this._fail('Quelle nicht gefunden', c.ref
        ? `Im Quell-Dashboard gibt es keinen Abschnitt mit der Kennung „${srcEsc(c.ref)}“ mehr. Er wurde gelöscht oder in ein anderes Dashboard verschoben.`
        : 'Kein Abschnitt enthält noch alle gemerkten Entitäten. Er wurde geändert oder gelöscht. Mit einer festen Kennung bleibt er auch nach Änderungen auffindbar.');
      return;
    }
    if (r.status === 'ambiguous') {
      this._fail('Quelle nicht eindeutig', `${c.ref ? `Die Kennung „${srcEsc(c.ref)}“ kommt` : 'Die gemerkten Entitäten kommen'} in mehreren Abschnitten vor:<ul>${r.hits.map((x) => `<li>${srcEsc(srcPlace(x))}</li>`).join('')}</ul>${c.ref ? 'Gib der Kopie eine neue Kennung, dann erscheint das Original wieder.' : 'Wähle den richtigen aus und vergib eine feste Kennung.'}`);
      return;
    }
    if (r.status === 'unmarked') {
      this._fail('Feste Kennung fehlt', 'Bisher ist nur die Nummer des Abschnitts gespeichert. Nach dem Verschieben könnte dort ein anderer stehen. Wähle ihn einmal neu aus.');
      return;
    }
    const sec = r.hits[0].sec;
    if (sec.strategy) { this._fail('Quelle ungeeignet', 'Dieser Abschnitt wird selbst von einer Strategy erzeugt.'); return; }
    const slim = { cards: sec.cards || [] };
    if (this._sec && JSON.stringify(slim) === JSON.stringify(this._sec)) return;      // unverändert: nichts anfassen
    this._apply(slim);
    this._store();
  }

  _store() {
    try { localStorage.setItem(this._key, JSON.stringify({ sec: this._sec, h: this._grid.offsetHeight || 0 })); } catch (e) { /* Speicher voll oder gesperrt */ }
  }

  _saveHeight() {
    if (!this._sec) return;
    clearTimeout(this._hT);
    this._hT = setTimeout(() => { if (this._sec && this._grid.offsetHeight) this._store(); }, 800);
  }

  /* Quelle nicht sicher zugeordnet: Bedienelemente entfernen und auch aus dem Zwischenspeicher nehmen */
  _fail(title, html) {
    this._clearCards(); this._sec = null; this._grid.style.minHeight = '';
    try { localStorage.removeItem(this._key); } catch (e) { /* egal */ }
    this._showNote(title, html, true);
  }

  _showNote(title, html, again) {
    if (this._note.querySelector('.box')) return;                                     // Auswahl ist offen: nicht unter den Fingern wegnehmen
    this._note.hidden = false; this._note.className = 'note';
    this._note.innerHTML = `<b>${srcEsc(title)}</b>${html}`;
    if (again && this._hass?.user?.is_admin) {
      const b = document.createElement('button');
      b.className = 'main again'; b.textContent = 'Abschnitt auswählen';
      b.addEventListener('click', () => this._renderSetup());
      this._note.append(b);
    }
  }

  /* Einrichtungshilfe direkt in der Karte: nötig, weil Strategies eigene Sections oft nur als YAML kennen */
  _renderSetup() {
    this._ensureRoot();
    this._note.hidden = false; this._note.className = 'note setup';
    if (!this._hass?.user?.is_admin) { this._note.innerHTML = '<b>Noch kein Abschnitt ausgewählt</b>Die Einrichtung ist nur mit Administratorrechten möglich.'; return; }
    if (this._note.querySelector('.box')) return;                                     // Auswahl läuft schon
    this._note.innerHTML = '<b>Abschnitt auswählen</b>Quelle wählen, dann die Zeilen unten in die Strategy übernehmen.<div class="box"></div><div class="out"></div>';
    const out = this._note.querySelector('.out');
    const picker = new SrcPicker(this._note.querySelector('.box'), (sel) => {
      if (!sel) { out.innerHTML = ''; return; }
      const y = `type: custom:section-ref-card\ndashboard: ${srcYamlStr(sel.dashboard)}\nref: ${srcYamlStr(sel.ref)}`;
      out.innerHTML = `<pre>${srcEsc(y)}</pre><button class="main">Kopieren</button>`;
      out.querySelector('button').addEventListener('click', (ev) => {
        const b = ev.currentTarget;
        const done = () => { b.textContent = 'Kopiert'; setTimeout(() => { b.textContent = 'Kopieren'; }, 1500); };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(y).then(done, () => this._copyOld(y, done));
        else this._copyOld(y, done);
      });
    });
    picker.open(this._hass, this._config);
  }

  _copyOld(text, done) {
    const t = document.createElement('textarea'); t.value = text; this.shadowRoot.append(t); t.select();
    try { if (document.execCommand('copy')) done(); } catch (e) { /* nichts */ } t.remove();
  }

  /* Karten setzen: Unveränderte Karten bleiben stehen, nur geänderte werden ersetzt */
  _apply(sec) {
    this._sec = sec;
    this._note.hidden = true; this._note.innerHTML = '';
    const old = [...this._items];
    const next = (sec.cards || []).map((cfg, i) => {
      const json = JSON.stringify(cfg);
      const at = old[i]?.json === json ? i : old.findIndex((o) => o?.json === json);
      if (at < 0) return this._makeItem(cfg, json);
      const it = old[at]; old[at] = null; return it;
    });
    old.forEach((o) => o && o.wrap.remove());
    next.forEach((it, i) => {
      const at = this._grid.children[i];
      if (at !== it.wrap) this._grid.insertBefore(it.wrap, at || null);
      this._size(it);
    });
    this._items = next;
  }

  _makeItem(cfg, json) {
    const wrap = document.createElement('div');
    wrap.className = 'it';
    const it = { json, wrap, el: null, cfg };
    if (customElements.get('hui-card')) {
      const el = document.createElement('hui-card');
      el.hass = this._hass; el.preview = false; el.config = cfg;
      if (typeof el.load === 'function') el.load();
      it.el = el;
    } else {
      // Rückfall, falls hui-card nicht vorhanden ist
      it.el = document.createElement('div');
      window.loadCardHelpers?.().then((h) => { const c = h.createCardElement(cfg); c.hass = this._hass; it.el.replaceWith(c); it.el = c; this._size(it); });
    }
    wrap.append(it.el);
    requestAnimationFrame(() => this._size(it));   // Kartenelemente laden teils verzögert
    return it;
  }

  _size(it) {
    let o = {};
    try { o = it.el.getGridOptions?.() || {}; } catch (e) { o = {}; }
    const g = { ...o, ...(it.cfg.grid_options || {}) };
    if (!it.cfg.grid_options?.columns && it.cfg.layout_options?.grid_columns) g.columns = it.cfg.layout_options.grid_columns * 3;
    let col = g.columns === 'full' || g.columns === undefined ? 12 : Math.min(12, Math.max(1, Math.round(Number(g.columns) || 12)));
    if (o.min_columns && col < o.min_columns) col = o.min_columns;
    const st = it.wrap.style;
    st.gridColumn = `span ${col}`;
    if (typeof g.rows === 'number' && g.rows > 0) {
      st.gridRow = `span ${g.rows}`;
      st.height = `calc(${g.rows} * (var(--row-height, 56px) + var(--row-gap, 8px)) - var(--row-gap, 8px))`;
    } else { st.gridRow = ''; st.height = ''; }
  }
}

/* ---------- Karteneditor ---------- */
class SectionRefCardEditor extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }); }

  setConfig(config) {
    const c = { ...(config || {}) };
    if (this._last && JSON.stringify(this._last) === JSON.stringify(c)) return;   // eigenes Echo: nicht neu zeichnen
    this._config = c;
    if (this._hass) this._render();
  }

  set hass(h) { const first = !this._hass; this._hass = h; if (first && this._config) this._render(); }

  _render() {
    if (!this._picker) {
      this.shadowRoot.innerHTML = `<style>:host{display:block;font-size:14px;color:var(--primary-text-color);--soft:rgba(128,128,128,.14)}${SRC_UI_CSS}
.foot{display:flex;justify-content:space-between;font-size:11px;color:var(--secondary-text-color);margin-top:14px}.foot a{color:inherit}</style>
<p>Zeigt einen Abschnitt aus einem normalen Dashboard. Geändert wird nur dort, hier erscheint die Änderung automatisch.</p>
<div class="pk"></div><div class="foot"><a href="${SRC_REPO}/issues/new/choose" target="_blank" rel="noreferrer">Fehler melden oder Wunsch äußern</a><span>Version ${SRC_VERSION}</span></div>`;
      this._picker = new SrcPicker(this.shadowRoot.querySelector('.pk'), (sel) => {
        if (!sel) return;
        const cfg = { ...this._config, dashboard: sel.dashboard, ref: sel.ref };
        delete cfg.view; delete cfg.section; delete cfg.anchor;
        this._last = cfg; this._config = cfg;
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: cfg }, bubbles: true, composed: true }));
      });
    }
    this._picker.open(this._hass, this._config);
  }
}

if (!customElements.get('section-ref-card')) customElements.define('section-ref-card', SectionRefCard);
if (!customElements.get('section-ref-card-editor')) customElements.define('section-ref-card-editor', SectionRefCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'section-ref-card')) {
  window.customCards.push({ type: 'section-ref-card', name: 'Section Ref Card', description: 'Zeigt einen Abschnitt aus einem anderen Dashboard, gepflegt nur an der Quelle.', preview: false, documentationURL: SRC_REPO });
}
console.info(`%c SECTION-REF-CARD %c ${SRC_VERSION} `, 'background:#5B9BD5;color:#000;font-weight:700', 'background:#EDEDED;color:#000');
