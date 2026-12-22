"""Prüft die Zuordnung im Browser. Aufruf: python3 test/t.py [Ordner für Bilder]"""
import sys, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = sys.argv[1] if len(sys.argv) > 1 else None
PAGE = '''<!doctype html><html><head><meta charset="utf-8"><meta name=viewport content="width=device-width">
<style>body{margin:0;padding:12px;background:#111;font-family:Roboto,Arial;--primary-text-color:#e1e1e1;--secondary-text-color:#9b9b9b;--card-background-color:#1c1c1c}
body.light{background:#fafafa;--primary-text-color:#212121;--secondary-text-color:#626262;--card-background-color:#fff}
hui-card{display:block;color:var(--primary-text-color)}</style></head><body><script>
customElements.define('hui-card', class extends HTMLElement{
  set config(c){this._c=c} load(){const h=this._c.type==='heading';this.innerHTML=`<div style="height:100%;box-sizing:border-box;border-radius:12px;display:flex;align-items:center;font-size:${h?16:13}px;${h?'':'justify-content:center;background:var(--card-background-color)'}">${this._c.name||this._c.heading}</div>`}
  getGridOptions(){return this._c.type==='heading'?{columns:12,rows:'auto'}:{columns:6,rows:1}}});
const t=(n)=>({type:'tile',name:n,entity:'switch.'+n.toLowerCase().replace(/[^a-z0-9]/g,'_')});
const H=(h,...n)=>({type:'grid',cards:[{type:'heading',heading:h},...n.map(t)]});
window.reset=()=>{localStorage.clear();window.DASH={views:[
 {title:'Start',path:'start',sections:[H('Klima','Bad'),H('Steckdosen','Lampe','Fernseher','Radio','Drucker'),H('Steckdosen Büro','Lampe','Fernseher','Monitor','Laptop')]},
 {title:'Keller',path:'keller',sections:[H('Werkstatt','Säge')]}]};window.SAVES=0};
reset();const J=x=>JSON.parse(JSON.stringify(x));
window.hass={user:{is_admin:true},states:{},callWS:async m=>{
  if(m.type==='lovelace/dashboards/list')return[{url_path:'dash-quelle',title:'Zuhause'}];
  if(m.type==='lovelace/config/save'){if(window.NOSAVE)throw{code:'error'};DASH=J(m.config);SAVES++;fire();return null}
  if(window.OFFLINE)throw{code:'x'};return J(DASH)},
 connection:{subscribeEvents:async cb=>{window.CB=cb;return()=>{}},addEventListener:(n,f)=>{window.READY=f}}};
window.fire=()=>window.CB&&CB({data:{url_path:'dash-quelle'}});
window.show=c=>{document.body.querySelectorAll('section-ref-card,section-ref-card-editor').forEach(e=>e.remove());const e=document.createElement('section-ref-card');e.setConfig({type:'custom:section-ref-card',...c});e.hass=hass;document.body.append(e);window.C=e};
window.seen=()=>[...C.shadowRoot.querySelectorAll('hui-card')].map(e=>e.textContent).join(',');
window.note=()=>{const n=C.shadowRoot.querySelector('.note');return n.hidden?'':n.innerText};
</script></body></html>'''
S = 'Steckdosen,Lampe,Fernseher,Radio,Drucker'
fails = []
def ok(name, cond, info=''):
    print(('OK    ' if cond else 'FEHLER') + ' ' + name + ('' if cond else f'  -> {info}'))
    if not cond: fails.append(name)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome')
    p = b.new_page(viewport={'width': 390, 'height': 760}, device_scale_factor=2)
    errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
    p.route('http://test.local/', lambda r: r.fulfill(body=PAGE, content_type='text/html'))
    p.goto('http://test.local/'); p.add_script_tag(path=str(ROOT / 'section-ref-card.js'))
    ev = p.evaluate
    def start(cfg, setup=''):
        ev("()=>{reset();window.OFFLINE=window.NOSAVE=false;%s;fire()}" % setup); ev('c=>show(c)', cfg); p.wait_for_timeout(60)
    def change(js): ev('()=>{%s;fire()}' % js); p.wait_for_timeout(60)
    def shot(n):
        if OUT: p.screenshot(path=f'{OUT}/{n}.png', full_page=True)
    def state(name, seen, note=''):
        a, n = ev('seen()'), ev('note()'); ok(name, a == seen and (note in n if note else n == ''), (a, n))
    R = {'dashboard': 'dash-quelle', 'ref': 'steck-1'}; M = "DASH.views[0].sections[1].ref_id='steck-1'"
    start(R, M); state('Kennung: angezeigt', S)
    change('DASH.views[0].sections.reverse()'); state('Kennung: in der Ansicht verschoben', S)
    change('DASH.views[1].sections.push(DASH.views[0].sections.splice(1,1)[0])'); state('Kennung: in andere Ansicht verschoben', S)
    change("DASH.views[1].sections[1].cards=[t('Neu')]"); state('Kennung: Inhalt komplett ersetzt', 'Neu')
    start(R, M); change('DASH.views[0].sections.splice(1,1)'); state('Gelöscht, ähnliche rückt nach: Hinweis', '', 'Quelle nicht gefunden'); shot('geloescht')
    ok('Gelöscht: auch aus Zwischenspeicher', ev('Object.keys(localStorage).length') == 0)
    ev('c=>show(c)', R); ok('Gelöscht: beim erneuten Öffnen nichts kurz sichtbar', ev('seen()') == '')
    p.wait_for_timeout(60); change("const s=H('Steckdosen','Lampe','Fernseher','Radio','Drucker');s.ref_id='steck-1';DASH.views[0].sections.push(s)"); state('Quelle wieder da: angezeigt', S)
    start(R, M); change('DASH.views[0].sections.splice(2,0,J(DASH.views[0].sections[1]))'); state('Dupliziert: Hinweis mit Orten', '', 'Abschnitt 3'); shot('doppelt')
    c = p.locator('section-ref-card'); c.locator('.again').click(); p.wait_for_timeout(60)
    c.locator('[data-dash="dash-quelle"]').click(); p.wait_for_timeout(60); c.locator('[data-view="0"]').click(); c.locator('[data-sec="2"]').click()
    c.locator('[data-mark]').click(); p.wait_for_timeout(80); state('Kopie neu gekennzeichnet: Original wieder da', S)
    # Zwei ähnliche Abschnitte mit alter Konfiguration
    A = {'dashboard': 'dash-quelle', 'view': 'start', 'section': 2}
    start({**A, 'anchor': 'switch.lampe, switch.fernseher, switch.radio, switch.drucker'}); state('Alt mit Merkmal: angezeigt', S)
    change('DASH.views[0].sections.reverse()'); state('Alt: verschoben', S)
    change('DASH.views[0].sections.splice(1,1)'); state('Alt: gelöscht, ähnliche bleibt: Hinweis', '', 'Quelle nicht gefunden')
    start({**A, 'anchor': 'switch.lampe, switch.fernseher'}); state('Alt: Merkmal passt auf zwei: Hinweis', '', 'nicht eindeutig')
    start(A); state('Nur Nummer: Hinweis', '', 'Kennung fehlt')
    # Umstellen einer alten Konfiguration: Das Speichern der Kennung löst eine Aktualisierung aus, die Ausgabe muss stehen bleiben
    for name, cfg in (('nur Nummer', A), ('Quelle fehlt', {'dashboard': 'dash-quelle', 'ref': 'weg-1'})):
        start(cfg); c.locator('.again').click(); p.wait_for_timeout(60)
        if name != 'nur Nummer': c.locator('[data-view="0"]').click()
        c.locator('[data-sec="1"]').click(); c.locator('[data-mark]').click(); p.wait_for_timeout(120)
        ok(f'Umstellen ({name}): Zeilen bleiben zum Kopieren stehen', c.locator('pre').count() == 1, ev('note()'))
        ev('READY()'); p.wait_for_timeout(60); ok(f'Umstellen ({name}): auch nach Wiederverbinden', c.locator('pre').count() == 1)
        ev("C.setConfig({type:'custom:section-ref-card',dashboard:'dash-quelle',ref:'gibtsnicht'})"); p.wait_for_timeout(60)
        ok(f'Umstellen ({name}): neue Konfiguration zeigt wieder den Hinweis', 'Quelle nicht gefunden' in ev('note()'), ev('note()'))
    # Verbindung, Zwischenspeicher
    start(R, M); ev('OFFLINE=true;fire()'); p.wait_for_timeout(60); state('Quelle kurz nicht erreichbar: bleibt stehen', S)
    ev('OFFLINE=false;DASH.views[0].sections.splice(1,1);READY()'); p.wait_for_timeout(60); state('Nach Wiederverbinden verpasste Löschung erkannt', '', 'nicht gefunden')
    start(R, M); ev('c=>show(c)', R); ok('Zwischenspeicher: sofort sichtbar', ev('seen()') == S)
    ev("[...C.shadowRoot.querySelectorAll('hui-card')].forEach(e=>e.tag=1)"); change("DASH.views[0].sections[1].cards[2].name='TV'")
    ok('Nur geänderte Karte ersetzt', ev("[...C.shadowRoot.querySelectorAll('hui-card')].filter(e=>e.tag).length") == 4)
    # Einrichtung
    start({}); c.locator('[data-dash="dash-quelle"]').click(); p.wait_for_timeout(60); c.locator('[data-view="0"]').click(); c.locator('[data-sec="1"]').click()
    ok('Ohne Kennung keine Ausgabe', c.locator('pre').count() == 0); shot('auswahl')
    before = ev('J(DASH)'); c.locator('[data-mark]').click(); p.wait_for_timeout(80); after = ev('J(DASH)')
    rid = after['views'][0]['sections'][1].pop('ref_id', None)
    ok('Schreibt nur ref_id', rid and before == after, rid); y = c.locator('pre').inner_text()
    ok('YAML mit Kennung', f'ref: {rid}' in y and 'section' not in y.split('\n', 1)[1], y); shot('auswahl_fertig')
    start({}); c.locator('[data-dash="dash-quelle"]').click(); p.wait_for_timeout(60); c.locator('[data-view="0"]').click(); c.locator('[data-sec="1"]').click()
    ev("DASH.views[0].sections.reverse();DASH.views[0].sections[1].cards.push(t('X'))"); c.locator('[data-mark]').click(); p.wait_for_timeout(80)
    ok('Quelle parallel geändert: nichts überschrieben', ev('SAVES') == 0 and 'inzwischen geändert' in ev('note()'))
    start({}); ev('NOSAVE=true'); c.locator('[data-dash="dash-quelle"]').click(); p.wait_for_timeout(60); c.locator('[data-view="0"]').click(); c.locator('[data-sec="1"]').click(); c.locator('[data-mark]').click(); p.wait_for_timeout(80)
    ok('Speichern nicht möglich: Handanleitung', 'ref_id:' in ev('note()'))
    # Editor
    start(R, M)
    ev("c=>{C.remove();document.body.className='light';const e=document.createElement('section-ref-card-editor');e.setConfig(c);e.hass=hass;e.addEventListener('config-changed',x=>window.LAST=x.detail.config);document.body.append(e)}", {'type': 'custom:section-ref-card', **A, **R})
    p.wait_for_timeout(80); e = p.locator('section-ref-card-editor')
    ok('Editor: aktuelle Quelle vorausgewählt', e.locator('[data-sec="1"].sel').count() == 1); shot('editor')
    e.locator('[data-sec="1"]').click(); ok('Editor: Ausgabe sauber', ev('LAST') == {'type': 'custom:section-ref-card', **R}, ev('LAST'))
    ok('Keine Skriptfehler', not errs, errs)
    b.close()
print(f'\n{len(fails)} Fehler'); sys.exit(bool(fails))
