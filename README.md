# Laserpointer

Foundry-VTT-Modul für Foundry 14. Es ergänzt den Ping um einen Laserpointer mit Leuchtspur, wie in Owlbear Rodeo: Du hältst eine Maustaste, bewegst die Maus, und alle Spieler auf derselben Szene sehen live eine Spur in deiner Spielerfarbe.

## Installation

Manifest-URL in Foundry unter *Module → Modul installieren* eintragen:

```
https://github.com/Anonymus484/laserpointer/releases/latest/download/module.json
```

Danach das Modul in der Welt aktivieren.

## Bedienung

Jeder Spieler wählt seinen Auslöser selbst unter *Einstellungen → Module → Laserpointer-Auslöser* (Client-Einstellung, gilt nur für dich):

| Auslöser | Verhalten |
|---|---|
| Mittlere Maustaste kurz (Standard) | Laser läuft, solange die Taste gedrückt ist. |
| Mittlere Maustaste lang | Laser startet nach langem Druck. |
| Rechte Maustaste lang | Laser startet nach langem Druck; Rechts-Ziehen verschiebt die Ansicht dabei nicht. |
| Linke Maustaste lang | Laser ersetzt den normalen Ping, nur im Standardmodus (Token-Ebene, Auswahlwerkzeug). |

- Der Laser läuft, solange die Taste gehalten wird. Loslassen beendet ihn; die Spur blendet in rund 0,6 s aus.
- Bei den langen Varianten bricht eine Mausbewegung von mehr als 6 Pixeln vor Ablauf des langen Drucks den Start ab.
- Mit „Linke Maustaste lang“ entfällt der normale Ping. Shift-Ping (Ansicht ziehen) und Alt-Ping (Alarm) bleiben immer erhalten. Mit Strg läuft kein Laser.
- Ein fremder Laser gilt nach 3 s ohne Nachricht als beendet.

## Voraussetzungen

- Foundry VTT 14 (verifiziert mit 14).
- Das Benutzerrecht „Auf der Karte pingen“ (`PING_CANVAS`) muss für den Spieler gesetzt sein.
- Das Modul nutzt den Socket (`module.laserpointer`); es ist keine weitere Einrichtung nötig.

## Technik

- Eine Datei: [scripts/laserpointer.js](scripts/laserpointer.js).
- Die Spur wird mit PIXI auf einer eigenen Ebene in `canvas.controls` gezeichnet (Schein, Kern, heller Mittelstrich, Kopfpunkt).
- Spurpunkte gehen mit rund 30 Hz über den flüchtigen Socket (`socket.volatile`); das Ende wird zuverlässig gesendet.
- Nachrichten gelten nur für dieselbe Szene und Ebene.
- Eingriffe in den Kern: `ControlsLayer#_onLongPress` (linker Langdruck) und `Canvas#_onDragRightMove` (Ansicht bleibt beim Rechts-Laser stehen).

## Autor

[Anonymus484](https://github.com/Anonymus484)

## Mitwirkende

Mitentwickelt mit [Claude](https://claude.com/claude-code) (Anthropic).
