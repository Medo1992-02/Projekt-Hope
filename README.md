# Projekt Hope

Ein Zombie-Survival-Spiel für den Browser – spielbar am PC und auf dem Handy.

Du wachst auf der **Insel Nadeschda** auf (*Nadeschda* heißt „Hoffnung“). Die Seuche hat die Insel erreicht, die Fähre kommt nicht mehr. Zwischen deutschen Fachwerkhäusern, slawischen Holzhütten, Zwiebeltürmen und Dorfbrunnen wandern die Toten. Überlebe so lange du kannst.

## Features

- **Zufällige Insel** bei jedem neuen Spiel: 2 Städte (Weißgrad, Kaltenmost) und bis zu 5 Dörfer mit deutsch-slawischen Namen, verbunden durch Land- und Schotterstraßen
- **Gebäude** zum Durchsuchen: Wohnhäuser, Lebensmittelläden (*Lebensmittel · Sklep*), Apotheken, Polizei (*Milicja*), Werkstätten, Gasthäuser (*Krčma*), Kirchen mit Zwiebelturm oder Spitzturm, Scheunen
- **Überleben:** Gesundheit, Hunger, Durst, Müdigkeit, Blutungen und Infektion (ein Biss ist tödlich)
- **Zombies** hören Lärm und sehen dich, folgen dir durch Türen und schlagen Fenster und Barrikaden ein
- **Kampf** mit Messer, Baseballschläger, Brechstange, Axt, Schaufel, Hammer, Pistole und Schrotflinte (Waffen nutzen sich ab)
- **Verbarrikadieren:** Hammer + Bretter + 2 Nägel pro Brett, bis zu 4 Bretter pro Tür oder Fenster
- **Tag und Nacht:** nachts siehst du kaum etwas – eine Taschenlampe hilft
- **Brunnen** in den Dörfern geben unbegrenzt Wasser, **Betten** zum Schlafen
- **Biome:** Taiga, Moor, Birkenhain, Mischwald, Heide, Sonnenblumensteppe, Felsklippen, Seen und Strände
- **Wetter:** Sonne, Wolken, Regen (übertönt Geräusche) und Nebel (weniger Sicht für alle)
- **Grafik-Qualität** Auto, Niedrig, Mittel, Hoch oder Ultra: echte Schatten, die mit der Sonne wandern, Grasbüschel, Wind, brennende Wracks mit Feuerschein, Filmkorn. „Auto“ schaltet herunter, wenn das Spiel ruckelt.
- **Blut & Gore** in drei Stufen (Aus, Normal, Extrem)
- **3D-Grafik im PS2-Stil** (WebGL mit three.js) mit dynamischer Auflösung für mindestens 30 FPS; klassische 2D-Ansicht als Alternative
- **Figuren mit Gelenken**, Gesichtern und Kleidung; Zombies mit fleckiger Haut, zerrissener, blutiger Kleidung
- **Apokalypse:** ausgebrannte Ruinen, Graffiti, Müll, Fässer, Straßensperren, Leichen zum Durchsuchen, umgekippte und brennende Wracks, Asche in der Luft
- **Sound:** Schritte, Schläge, Schüsse, Zombie-Stöhnen, Türen, Glas, Regen, Wind und Grillen, alles live im Browser erzeugt
- **Automatisches Speichern** im Browser
- **Handy-Steuerung** mit Joystick und Buttons, als App auf dem Home-Bildschirm installierbar

## Herunterladen und spielen (PC)

1. Öffne die Datei [`download/Projekt-Hope.html`](download/Projekt-Hope.html) hier auf GitHub und klicke oben rechts auf **Download raw file** (Pfeil nach unten).
2. Doppelklick auf die heruntergeladene Datei – das Spiel startet in deinem Browser.

Es läuft komplett offline, ohne Installation. Der Spielstand wird im Browser gespeichert.

## Steuerung

| Aktion | PC | Handy |
|---|---|---|
| Laufen | WASD / Pfeiltasten | linke Bildschirmhälfte ziehen |
| Rennen | Shift | 🏃 |
| Angreifen | Linksklick / Leertaste | ⚔️ (zielt automatisch) |
| Benutzen (Tür, Fenster, Schrank, Brunnen, Bett) | E | ✋ |
| Verbarrikadieren | B | 🔨 |
| Rucksack / Karte | I / M | 🎒 / 🗺️ |
| Waffe wechseln / Nachladen | Q / R | Waffe antippen / ⟳ |
| Pause | Esc | ⏸ |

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
| `src/world.ts` | Inselgenerator: Gelände, Straßen, Städte, Dörfer, Gebäude, Möbel |
| `src/game.ts` | Spielregeln: Spieler, Zombies, Kampf, Plündern, Speichern |
| `src/items.ts` | Gegenstände und was in welchem Schrank liegen kann |
| `src/render.ts` | Grafik (Canvas): Boden, Häuser, Dächer, Figuren, Nacht |
| `src/ui.ts` | Anzeigen, Rucksack, Karte, Menüs, Handy-Buttons |
| `src/input.ts` | Tastatur, Maus und Touch-Joystick |

## Ideen für später

Crafting, Fähigkeiten, die mit der Zeit besser werden, Gärten und Landwirtschaft, Autos, Generatoren und Strom, Radio und Story-Ereignisse, Soundeffekte, Mehrspieler.
