# Projekt Hope

Ein Zombie-Survival-Spiel für den Browser – spielbar am PC und auf dem Handy.

Du wachst auf der **Insel Nadeschda** auf (*Nadeschda* heißt „Hoffnung“). Die Seuche hat die Insel erreicht, die Fähre kommt nicht mehr. Zwischen deutschen Fachwerkhäusern, slawischen Holzhütten, Zwiebeltürmen und Dorfbrunnen wandern die Toten. Überlebe so lange du kannst.

## Features

**Ziel und Story**
- **Notfunk über das Kurbelradio:** Meldungen über die Tage, ein Evakuierungsschiff (Tag 3–6 je nach Schwierigkeit, 6–10 Uhr) und eine letzte Chance per Hubschrauber – erreichst du sie, gewinnst du
- **Ereignisse:** Versorgungsabwürfe mit rotem Rauch, Hubschrauber-Überflüge, Horden in Blutmond-Nächten, Gewitter
- **Mirek**, ein Überlebender, der tauscht und eine Nebenaufgabe hat; ein überrannter **Militärposten** voller Waffen; ein abgestürzter **Weihnachtsschlitten**; ein kaputtes **Fischerboot** als zweiter Weg zur Flucht
- **16 Notizen** mit Geschichten der Inselbewohner, **25+ Erfolge**, Statistiken am Ende

**Überleben**
- **Zufällige Insel** mit Städten, Dörfern, Biomen (Taiga, Moor, Heide, Steppe …), Seen und Stränden; Karte mit Erkundungs-Nebel
- Hunger, Durst, Müdigkeit, Blutungen, Infektion (mit Fieber und Husten), sichtbare Wunden und Verbände
- **Fähigkeiten**, die durch Benutzen steigen: Nahkampf, Schießen, Zimmern, Erste Hilfe, Fitness, Schleichen
- **Berufe** zum Start: Polizist, Zimmermann, Sanitäterin, Jäger, Sportlerin, Koch, Arbeitslos
- **Bauen:** Verbände, Molotow-Cocktails, Speer, Nagelschläger, Bogen und Pfeile, Lagerfeuer, Erste-Hilfe-Kasten, Wanderrucksack
- **Jagen, kochen, anbauen:** Hirsche und Hasen, Fleisch am Lagerfeuer braten, Kartoffeln pflanzen und ernten
- **Taschen** zum Anlegen (Plastiktüte bis Wanderrucksack), am Körper sichtbar
- **Ein Hund** als Begleiter, den man zähmen kann

**Kampf und Zombies**
- Nahkampfwaffen mit eigenen Animationen (Stich, Schwung, Hieb von oben), Pistole, Schrotflinte, Bogen, Molotow, Handgranaten, Wecker zum Ablenken
- **Zombie-Typen:** normal, dick, dürr, Kriecher, Schreier, Riese, Polizist, Arbeiter, Arzt, Soldat
- Kopf und Arme können abgeschlagen werden, Zombies brennen, fallen mit Türen in den Raum
- **Fahrbare Autos** mit Benzin, Zapfsäulen in den Städten, Zombies überfahren

**Häuser**
- Fenster öffnen und hindurchklettern, abgeschlossene Türen aufbrechen, Möbel vor Türen schieben, verbarrikadieren

**Technik**
- **3D-Grafik im PS2-Stil** (three.js) mit Qualitätsstufen und mindestens 30 FPS; klassische 2D-Ansicht
- Wetter: Sonne, Regen, Gewitter, Nebel, Schnee; Wasser mit Wellen
- **Pixel-Intro** mit Zombie-Kopf zum Wegschlagen, weihnachtlich
- **Sound und Musik** live im Browser erzeugt
- **Handy-Steuerung**, automatisches Speichern, als App installierbar, Download als eine Datei

## Herunterladen und spielen (PC)

1. Öffne die Datei [`download/Projekt-Hope.html`](download/Projekt-Hope.html) hier auf GitHub und klicke oben rechts auf **Download raw file** (Pfeil nach unten).
2. Doppelklick auf die heruntergeladene Datei – das Spiel startet in deinem Browser.

Es läuft komplett offline, ohne Installation. Der Spielstand wird im Browser gespeichert.

## Steuerung

| Aktion | PC | Handy |
|---|---|---|
| Laufen · Rennen | WASD / Pfeiltasten · Shift | Joystick · Rennen |
| Angreifen | Linksklick / Leertaste | roter Knopf (zielt automatisch) |
| Benutzen | E | Hand |
| Zweite Aktion (Bretter, Aufbrechen, Schieben, Einsteigen, Zuhause) | B | Knopf neben der Hand |
| Rucksack · Bauen · Karte · Radio | I · C · M · N | Knöpfe oben rechts |
| Schnellleiste | 1–5 | antippen |
| Waffe wechseln · Nachladen / Hupe | Q · R | Waffe antippen · Laden |
| Pause | Esc | Pause |

## Selbst starten

Du brauchst [Node.js](https://nodejs.org) (Version 20 oder neuer).

```bash
npm install
npm run dev      # startet das Spiel auf http://localhost:5173
npm run build    # baut die fertige Version in den Ordner dist/
npm run datei    # baut download/Projekt-Hope.html (eine Datei zum Herunterladen)
```

## Online spielen (GitHub Pages)

Bei jedem Push auf `main` baut GitHub das Spiel automatisch und veröffentlicht es.
Einmalig einschalten: im Repo **Settings → Pages → Source: GitHub Actions** wählen.
Danach ist das Spiel unter `https://<dein-name>.github.io/Projekt-Hope/` erreichbar.

## Aufbau des Codes

| Datei | Inhalt |
|---|---|
| `src/world.ts` | Inselgenerator: Gelände, Biome, Straßen, Städte, Dörfer, Gebäude, Möbel, Schlitten, Militärposten |
| `src/game.ts` | Spielregeln: Spieler, Zombies, Kampf, Plündern, Autos, Tiere, Hund, Feuer, Speichern |
| `src/story.ts` | Notfunk, Rettung, Abwürfe, Hubschrauber, Horden, Blutmond |
| `src/trader.ts` | Mirek, der Händler |
| `src/progress.ts` | Fähigkeiten, Statistiken, Erfolge |
| `src/crafting.ts` | Bau-Rezepte |
| `src/items.ts` | Gegenstände und was in welchem Behälter liegen kann |
| `src/notes.ts` | Notizen der Inselbewohner |
| `src/character.ts` | Aussehen und Beruf deines Charakters |
| `src/render3d.ts`, `src/three-kit.ts` | 3D-Grafik |
| `src/render.ts` | klassische 2D-Grafik |
| `src/ui.ts`, `src/menu.ts`, `src/icons.ts` | Anzeigen, Rucksack, Karte, Radio, Handel, Menüs, Pixel-Icons |
| `src/intro.ts` | das Pixel-Intro |
| `src/audio.ts` | Sounds und Musik |
| `src/input.ts` | Tastatur, Maus und Touch-Joystick |
