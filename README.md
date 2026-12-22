<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/banner-dark.svg">
    <img src="assets/logo/banner.svg" alt="Section Ref Card" width="520">
  </picture>
</p>

# Section Ref Card

Eine Home-Assistant-Karte, die einen Abschnitt (Section) aus einem anderen Dashboard anzeigt. Gepflegt wird er nur dort, Änderungen erscheinen automatisch. Gedacht vor allem für Strategy-Dashboards, in denen eigene Abschnitte sonst als YAML kopiert werden müssen.

**Grundsatz: lieber nichts zeigen als den falschen Abschnitt.**

<img src="docs/auswahl.png" width="32%" alt="Abschnitt auswählen"> <img src="docs/geloescht.png" width="32%" alt="Quelle gelöscht"> <img src="docs/doppelt.png" width="32%" alt="Quelle doppelt">

## So wird die Quelle gefunden

Abschnitte haben in Home Assistant keine ID, und ihre Nummer ändert sich beim Verschieben. Die Karte vergibt deshalb beim Auswählen auf Knopfdruck eine feste Kennung und speichert sie als `ref_id` am Quell-Abschnitt:

```yaml
# im Quell-Dashboard
- type: grid
  ref_id: steckdosen-x7k2
  cards: [...]
```

Home Assistant behält unbekannte Schlüssel eines Abschnitts beim Bearbeiten, Verschieben und Duplizieren bei. Gesucht wird die Kennung im ganzen Quell-Dashboard, nie eine Nummer oder etwas Ähnliches.

| Was an der Quelle passiert | Was die Karte zeigt |
|---|---|
| Abschnitt verschoben, auch in eine andere Ansicht | weiterhin den richtigen Abschnitt |
| Inhalt geändert oder komplett ersetzt | den neuen Inhalt |
| Zwei ähnliche Abschnitte | den mit der Kennung, der andere spielt keine Rolle |
| Abschnitt gelöscht | Hinweis „Quelle nicht gefunden“, keine Bedienelemente |
| Abschnitt dupliziert (Kennung doppelt) | Hinweis mit den Fundorten; die Kopie bekommt per Knopf eine neue Kennung |
| Quelle gelöscht, neuer Abschnitt mit gleichem Namen | Hinweis; die Kennung enthält einen Zufallsteil und wird nicht wiederverwendet |
| Quell-Dashboard kurz nicht erreichbar | den letzten Stand |

## Funktionen

- Zeigt beim Öffnen sofort den letzten Stand aus dem Speicher des Geräts und gleicht im Hintergrund ab; nur geänderte Karten werden ersetzt
- Übernimmt Änderungen ohne Neuladen, auch nach einer Verbindungsunterbrechung
- Auswahl direkt in der Karte mit fertigen Zeilen zum Kopieren, weil Strategies eigene Abschnitte oft nur als YAML annehmen

## Installation über den Marketplace

Ab Home Assistant 2026.11 (vorher HACS):

1. Einstellungen → Marketplace → „Über Link hinzufügen“
2. Repository: `https://github.com/LinnFidelius/section-ref-card`, Typ: Dashboard
3. „Section Ref Card“ installieren und die App neu laden

Mit HACS vor 2026.11 genauso über „Benutzerdefinierte Repositories“.

## Updates

Neue Versionen erscheinen als GitHub-Release. Der Marketplace zeigt sie als Update an; nach dem Aktualisieren die App bzw. den Browser neu laden.

## Schritt für Schritt einrichten

Beispiel mit einem Strategy-Dashboard. Das **Quell-Dashboard** ist ein normales Dashboard, in dem du den Abschnitt pflegst. Im **Ziel-Dashboard** soll er erscheinen.

1. **Quelle anlegen:** Im Quell-Dashboard den gewünschten Abschnitt bauen und speichern. Die Ansicht muss vom Typ „Abschnitte“ sein.
2. **Leere Karte einfügen:** Im Editor des Ziel-Dashboards einen eigenen Abschnitt anlegen (in der simon42-Strategy unter „Eigene Sections“, mit einem frei gewählten Schlüssel) und nur das eintragen:

   ```yaml
   type: grid
   cards:
     - type: custom:section-ref-card   # Quelle wird gleich in der Karte gewählt
   ```

3. **Abschnitt auswählen:** Speichern und das Ziel-Dashboard öffnen. Dort zeigt die Karte „Abschnitt auswählen“. Nacheinander Dashboard, Ansicht und Abschnitt antippen.
4. **Kennung vergeben:** In derselben Karte auf „Kennung vergeben“ tippen. Hat der Abschnitt schon eine Kennung, entfällt dieser Schritt. Im Quell-Dashboard ist nichts von Hand einzutragen.
5. **Zeilen übernehmen:** Auf „Kopieren“ tippen und im Editor des Ziel-Dashboards die Zeile `- type: custom:section-ref-card` durch die kopierten Zeilen ersetzen. Der Bindestrich bleibt vor `type`, `dashboard` und `ref` stehen genau darunter:

   ```yaml
   type: grid
   cards:
     - type: custom:section-ref-card
       dashboard: dashboard-quelle      # URL des Quell-Dashboards
       ref: steckdosen-x7k2             # Kennung des Abschnitts (ref_id)
   ```

6. **Fertig:** Nach dem Speichern erscheint der Abschnitt. Geändert wird er ab jetzt nur noch im Quell-Dashboard.

In einem normalen Dashboard geht es kürzer: Karte hinzufügen → „Section Ref Card“ und die Quelle direkt im Karteneditor wählen. Das Kopieren entfällt.

### Kennung nachsehen oder selbst eintragen

Im Quell-Dashboard den Abschnitt bearbeiten → „Code-Editor anzeigen“. Die Kennung steht in der Zeile `ref_id`, meist ganz unten. Dort lässt sie sich auch von Hand eintragen; sie darf im Quell-Dashboard nur einmal vorkommen.

### Wenn ein Hinweis erscheint

| Hinweis | Was zu tun ist |
|---|---|
| Quelle nicht gefunden | Der Abschnitt wurde gelöscht oder in ein anderes Dashboard verschoben. Über „Abschnitt auswählen“ einen neuen wählen und die Zeilen ersetzen |
| Quelle nicht eindeutig | Der Abschnitt wurde dupliziert. Über „Abschnitt auswählen“ die Kopie antippen und „Neue Kennung vergeben“, danach erscheint das Original wieder. An den Zeilen ändert sich nichts |
| Feste Kennung fehlt | Eintrag aus einer älteren Version, der nur die Nummer kennt. Weiter ab Schritt 3 |

## Alle Optionen

| Option | Standard | Beschreibung |
|---|---|---|
| `dashboard` | – | URL-Pfad des Quell-Dashboards, `""` für die Übersicht |
| `ref` | – | Kennung, die am Quell-Abschnitt als `ref_id` steht |
| `anchor` | – | Nur für Konfigurationen aus 0.2.0: Entitäten, durch Komma getrennt. Alle müssen in genau einem Abschnitt vorkommen, sonst erscheint ein Hinweis. Weniger sicher als `ref` |

`view` und `section` aus älteren Versionen dienen nicht mehr zum Finden der Quelle.

## Hinweise zur Funktion

- „Kennung vergeben“ speichert das Quell-Dashboard mit der zusätzlichen Zeile `ref_id`. Wurde es inzwischen woanders geändert, bricht die Karte ab und überschreibt nichts. Bei Dashboards im YAML-Modus trägst du die Zeile selbst ein.
- Einrichten können nur Administratoren, anzeigen alle.
- Wird das Original gelöscht, während noch ein Duplikat mit derselben Kennung besteht, gilt das Duplikat als Quelle.
- Einstellungen des Abschnitts selbst (Sichtbarkeit, Hintergrund, Breite) werden nicht übernommen, die seiner Karten schon.
- Abschnitte und Dashboards, die selbst von einer Strategy erzeugt werden, können nicht als Quelle dienen.
- Die Zuordnung prüft `python3 test/t.py` in einem Browser (Playwright und Chrome nötig).

## Weitere Karten dieser Reihe

- [Shutter Card](https://github.com/LinnFidelius/shutter-plan): Rollläden nach Sonne und Zeitfenster
- [Energiefluss Card](https://github.com/LinnFidelius/energiefluss-card): Energiefluss im Stil der SMA-App
- [Server Card](https://github.com/LinnFidelius/server-card): Hypervisor und NAS auf einen Blick
- [Room Climate Card](https://github.com/LinnFidelius/room-climate-card): Raumklima nach Stockwerken
- [Update Card](https://github.com/LinnFidelius/update-card): Updates für Karten und Integrationen
- [Smart-Home-Icons](https://github.com/LinnFidelius/smart-home-icons): Symbole und Icons im einheitlichen Stil

## Hinweise

- Code und Texte dieses Projekts wurden mit Claude (KI von Anthropic) erstellt und vom Betreiber des Repositorys geprüft und getestet.
- Privates Hobbyprojekt ohne Gewähr und ohne Support-Zusage. Nutzung auf eigene Verantwortung.
- Kein offizielles Home-Assistant-Projekt und mit keinem Hersteller verbunden.
- Die Karte sendet keine Daten nach außen.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
