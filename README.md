# Rally Horizon

**Rally Horizon** ist ein eigenständiges 3D-Rally-Spiel für den Browser, vollständig gebündelt in einer einzigen HTML-Datei (`index.html`). Es unterstützt sowohl einen **1-Spieler-Zeitjagd-Modus** mit Streckenrekorden als auch einen lokalen **2-Spieler-Splitscreen-Modus** auf vier thematisch unterschiedlichen Strecken.

---

## Features

- **1-Spieler & 2-Spieler Splitscreen:** Alleine auf Bestzeitenjagd oder zu zweit am selben Bildschirm (inkl. Fahrzeugkollisionen, Rammen & Funkenflug).
- **4 spielbare Welten** mit individueller Physik, Gravitation, Beleuchtung und dynamischen Gefahren:

| Etappe | Strecke | Gravitation | Strecken-Highlights & Gefahren |
| :--- | :--- | :--- | :--- |
| **01** | **Grand Canyon** | `9,81 m/s²` | 14 enge Steilwandkurven, Holz-Hängebrücke, 4× 360°-Schrauben, 360°-Looping, 5 Schanzen mit Landungsrampe, rollende Felsbrocken & Seitenwind-Böen |
| **02** | **Mond** *(Mare Tranquillitatis)* | `1,62 m/s²` *(Low-G)* | 14 Mond-Steilwandkurven, 4× 360°-Schrauben, 360°-Looping, Astronaut, Rakete & Satellit, herabfallende Meteoriten & eisige Rutschzonen |
| **03** | **Smaragd-Dschungel** | `9,81 m/s²` | Holz-Strecke mit Lianen, Bäumen, Flüssen, Affen & Vögeln, Holz-Hängebrücke, 4× 360°-Holz-Schrauben, 360°-Looping, rutschige Moos-Planken, morsche Bretter & Baumstamm-Schikanen |
| **04** | **Candy Land** *(Regenbogen-Candy)* | `9,81 m/s²` | Regenbogen-Süssigkeiten-Strecke mit Zuckerstangen-Rändern, Waffel-Hängebrücke über einen Regenbogen-Sirup-Fluss, 4× 360°-Schrauben, 360°-Looping, 5 Schanzen, Regenbogen-Glaces & Lollipops als Pflanzen, Riesen-Donuts, rollende Riesen-Bonbons, Zuckerguss-Rutschzonen & Zuckerstangen-Schikanen |

- **Kameraperspektiven:** Dynamische Third-Person- und First-Person-Kamera (inkl. Loop- und Schrauben-Ausrichtung).
- **Rally-HUD:** Live-Timer, Bestzeit/Streckenrekord, Ziel-Kompass mit Distanz- und Fortschrittsanzeige, Minimap, Tacho, Gang- & Drehzahlanzeige sowie Status-Indikatoren (`GEFAHR`, `IN DER LUFT`, `DRIFT`, `HOLPRIG`, `GERAMMT!`).
- **Zielauswertung:** Zeigt Gesamtzeit, Rekord-Delta, Höchstgeschwindigkeit und weitesten Sprung (im 2P-Modus als direkter Duell-Vergleich).
- **Audio & Bestzeiten:** Synthetisierter Sound über die Web Audio API (stummschaltbar) sowie automatische Speicherung der persönlichen Streckenrekorde im Browser (`localStorage`).

---

## Spielen / Starten

Da das gesamte Spiel inklusive Engine und Texturen in `index.html` enthalten ist, sind weder ein Build-Schritt noch eine Internetverbindung erforderlich:

1. **Direkt im Browser öffnen:** `index.html` herunterladen oder das Repository klonen und die Datei per Doppelklick in einem modernen Browser mit WebGL-Unterstützung öffnen.
2. **Optional über einen lokalen Webserver:**
   ```bash
   python3 -m http.server 8000
   ```
   Anschließend `http://localhost:8000` im Browser aufrufen.
3. **Optional via GitHub Pages:** Das Repository kann direkt über GitHub Pages (`main`-Branch, Root-Verzeichnis) als Web-App bereitgestellt werden.

---

## Steuerung

### 1-Spieler-Modus

| Taste | Aktion |
| :--- | :--- |
| `W` `A` `S` `D` oder `↑` `←` `↓` `→` | Gas, Bremse & Lenken |
| `←`/`→` + `↓`/`S` oder `Space` | Driften |
| `C` | Kamera wechseln (First / Third Person) |
| `R` | Fahrzeug zurück auf die Strecke setzen |

### 2-Spieler-Modus (Splitscreen)

| Aktion | Spieler 1 (Links · Blau `#5`) | Spieler 2 (Rechts · Rot `#8`) |
| :--- | :--- | :--- |
| **Fahren & Lenken** | `W` `A` `S` `D` | `↑` `←` `↓` `→` |
| **Driften** | `A`/`D` + `S` oder `Shift` | `←`/`→` + `↓` oder `Enter` |
| **Kamera wechseln** | `C` | `N` |
| **Zurück auf die Strecke** | `R` | `P` |

### Allgemeine Tasten

| Taste | Aktion |
| :--- | :--- |
| `1` / `2` / `3` / `4` | Direkt zur Strecke wechseln (Grand Canyon / Mond / Dschungel / Candy Land) |
| `Backspace` | Aktuelle Etappe neu starten |
| `Esc` | Startmenü öffnen |
| `M` | Ton an / aus |
| `Enter` / `Space` *(im Startmenü)* | Rennen starten |

---

## Technischer Aufbau (`index.html`)

Das Projekt besteht aus einer einzelnen, in sich geschlossenen Datei (`index.html`, ca. 1,75 MB):

- **Rendering:** WebGL mit eingebettetem Three.js.
- **Texturen:** 12 eingebettete PBR-Texturen (Albedo-, Normal- und Roughness-Maps für Grand Canyon, Mond, Dschungel-Boden und Dschungel-Holz) als Base64-Data-URIs in `window.__EMBEDDED_TEXTURES__`.
- **Audio:** Prozedurale Klangerzeugung über die Web Audio API.
- **Persistenz:** Lokale Speicherung der Bestzeiten je Strecke unter dem `localStorage`-Schlüssel `rally_horizon_best_<trackId>`.

---

## Free World Editor (`/editor/`)

Unter `/editor/` läuft der Free World Editor aus dem Projekt `marcbuholzer-cpu/Free_World`, unverändert mit allen Werkzeugen, Texturen, Gebäuden, Pflanzen, Straßen und Flüssen. Im Startmenü führt der Link **🛠️ Editor** dorthin.

**Passwortschutz:** Der Editor ist nur nach Anmeldung erreichbar. Die Prüfung läuft auf dem Server:

- `middleware.js` lässt `/editor/` (auch Code und Texturen) nur mit dem Anmelde-Cookie durch, sonst leitet es auf `editor-login.html` um.
- `api/editor-login.js` vergleicht das Passwort mit der Umgebungsvariable `EDITOR_PASSWORD` und setzt ein HttpOnly-Cookie (30 Tage). Ein neues Passwort meldet alle ab.
- Ohne `EDITOR_PASSWORD` bleibt der Editor gesperrt.

**Einrichten auf Vercel** (Projekt, Settings, Environment Variables):

1. `EDITOR_PASSWORD` setzen (Production und Preview).
2. Für „Online speichern“ im Editor einen Blob-Speicher mit öffentlichem Zugriff verbinden (Storage, Blob). Das setzt `BLOB_READ_WRITE_TOKEN`. `api/worlds.js` liest die Liste öffentlich; Speichern und Löschen gehen nur mit Editor-Anmeldung.

**Editor aktualisieren** (nach Änderungen im Free_World-Projekt), im Ordner `Free_World/web`:

```bash
npm install && npm run build:rally
```

(`build:rally` baut mit `--base=/editor/` nach `../../rally-horizon/editor` und schaltet das Veröffentlichen von Freeride-Welten ein.)

(Der Pfad `../../rally-horizon` setzt voraus, dass beide Projekte nebeneinander liegen.)

## Eigene Freeride-Welten aus dem Editor

Im Editor (Reiter Import/Export, Abschnitt „Rally Horizon: Freeride-Welt“) veröffentlicht **Veröffentlichen** die aktuelle Welt als Freifahrt-Welt. Im Spiel erscheint sie im Startmenü unter der Kachel „Free World 3D“ in der Auswahl „Free-World-3D-Welt“.

- Gespeichert wird in Vercel Blob unter `freeride/<id>/`: `world.glb.gz` (das 3D-Modell), `phys.json` (Straßen mit Fahrbahnhöhe und Brücken, Kreuzungen, Flüsse, Gebäude-Grundrisse, Baumstämme und Felsen, Leitplanken und Mittelwände) und `height.bin` (Höhenraster). `meta.json` wird zuletzt hochgeladen; erst dann steht die Welt in der Liste.
- `GET /api/worlds?kind=freeride` liefert die Liste (öffentlich). Veröffentlichen und Entfernen gehen nur mit Editor-Anmeldung.
- Das Auto startet auf der längsten Autobahn, sonst auf der längsten Straße. Eine Welt ohne Straße lässt sich nicht veröffentlichen.
- Online fährt ein Gast automatisch in derselben Welt wie der Host (Strecken-ID `fwpub-<id>`).
- Voraussetzung: Blob-Speicher verbunden (`BLOB_READ_WRITE_TOKEN`).

## Minimap in der Freifahrt

In den Freifahrt-Welten zeigt unten links eine kleine Karte die Insel mit Straßen, Fluss, deinem Auto und dem anderen Spieler (Online-Mitspieler oder KI-Gegner). Die große Karte oben rechts ist dort ausgeblendet. Auf Touch-Geräten sitzt die Karte über dem Lenkfeld.

## Chat

Der runde Knopf links in der Mitte öffnet in jedem Spielmodus und im Menü einen Chat für alle Spieler (etwa 8 cm breit). Lesen kann jeder, schreiben nur angemeldete Spieler (höchstens 200 Zeichen, eine Nachricht pro 1,5 Sekunden). Die Nachrichten liegen in der bestehenden Datenbank (Tabelle `rh_chat`, die letzten 500 bleiben erhalten), Endpunkt `api/chat.js`. Ein Punkt am Knopf zeigt ungelesene Nachrichten.

## Fliegendes Auto (Modell und Lizenz)

Das fliegende Auto (`models/flycar.glb`) ist ein 3D-Modell von [Ddiaz Design](https://sketchfab.com/ddiaz-design) ([Sketchfab](https://sketchfab.com/3d-models/2013-lamborghini-egoista-concept-cce6eb2322a74a079b8fdd596e6b932f)), lizenziert unter [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). In den Texturen sind die Markenzeichen und die Kennzeichen-Schrift übermalt (Formen unverändert); das Spiel skaliert das Modell nur auf 4,6 m und lässt es schweben. Die Lizenz erlaubt nur nicht kommerzielle Nutzung. Die Namensnennung steht auch im Automenü (Taste 1 oder Steuerkreuz rechts in der Freifahrt).
