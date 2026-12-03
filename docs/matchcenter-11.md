# FVE MatchCenter 11.0 – Vereinskalender & Platzbelegung

Entwicklungszweig. Nicht in Produktion bereitgestellt.

## Grundlage

- Kalenderquellen: offizielle, berechtigte DFBnet/FUSSBALL.DE-Daten (Export oder bestätigte Schnittstelle), MatchCenter-Meldungen und manuelle Belegungen.
- Jede offizielle Begegnung behält ihre eindeutige Spiel-ID; MatchCenter-Meldungen werden mit offiziellen Begegnungen erst nach eindeutiger Zuordnung verknüpft.
- Jeder physische Platz besteht aus belegbaren Einheiten. Ein Großfeld belegt beide Hälften; zwei Halbplätze dürfen parallel genutzt werden, sofern die örtlichen Gegebenheiten das erlauben.
- Zeiten werden in deutscher Ortszeit betrachtet; Spielzeit, Halbzeit, Vorbereitungs- und Wechselpuffer sind je Altersklasse/Spielart einstellbar. Standardwerte sind nur Planungsannahmen. E/F/G-Spielformen und besondere Wettbewerbe müssen vor Aktivierung passend eingestellt werden.
- Ein unbekannter Platz, eine unklare Spielzeit oder ein unvollständiger Import darf nie als gesichert frei ausgegeben werden.
- Absagen und Auswärtsspiele blockieren keinen heimischen Platz. Offene Meldungen reservieren ihn, sobald die serverseitige Prüfung aktiviert ist.
- Die SQL-Migration stellt eine Datenbankregel für konkurrierende neue Reservierungen bereit; bei Änderungen müssen Veranstaltungs- und Platzzuordnungen atomar aktualisiert werden. Noch keine produktive Migration durchgeführt.
- CSV-Import ist als überprüfbare Vorschau implementiert; Spaltenzuordnung muss mit einem echten autorisierten Export verifiziert werden. Verlegte Spiele sind beim Import zu prüfen, sobald ein neuer Termin vorliegt.

## Nächste Schritte

Stand 03.12.2026: Die privaten Kalendervorschauen können wiederholte berechtigte CSV-Exporte anhand der offiziellen Spielnummer zusammenführen und Absagen bzw. Verlegungen sichtbar machen. Fehlende Zeilen werden nicht als Absage interpretiert; eine Status-Spalte ist für Aktualisierungen erforderlich. Die Daten bleiben in der Sitzung. Die automatische Anbindung benötigt noch einen bestätigten Datenzugang; Widgets dienen der Anzeige, nicht dem strukturierten Datenimport. Keine produktive Migration oder externe Datenverbindung eingerichtet.

1. Tatsächliche FVE-Plätze und Teilflächen, Wechselzeiten und Jugend-Spielzeitprofile bestätigen.
2. Eine reale Beispiel-CSV aus dem berechtigten DFBnet-Vereinsspielplan oder der Spielstättenbelegung bereitstellen. Falls kein strukturierter Export verfügbar ist, offiziellen Datenzugang abklären. Ein eingebettetes Widget allein ist keine verlässliche Kollisionsdatenquelle.
3. Geschützte Import- und Kalender-API in den Worker integrieren. Import-Vorschau, manuelle Platzzuordnung, Abgleich und Aktualitätsanzeige, Wochenansicht und konfliktfreie Zeitvorschläge im Jugendleiter-Dashboard.
4. Neue Meldungen in einem atomaren D1-Vorgang prüfen und Platz reservieren. Keine E-Mail/Telegram-Nachricht bei abgelehnter Kollision. Vorhandene Meldungen ohne zugeordneten Platz anzeigen, statt sie als frei zu behandeln.
5. Push-Benachrichtigungen: freiwilliger Opt-in pro installiertem Gerät, täglicher Heimspiel-Überblick um 08:00 Uhr deutscher Ortszeit, inklusive erster Mannschaft. Web-Push-Schlüssel ausschließlich serverseitig, Abmeldung und ungültige Geräteendpunkte berücksichtigen. Keine Push-Nachricht bei leerem Heimspielplan. Die Text-Erstellung ist mit `dailyHomeSummary` vorbereitet; die Benachrichtigungstechnologie wird nach dem Kalender angebunden.
6. Isoliert mit Testdaten prüfen, erst danach produktiv migrieren.

## Regressionstest

`node worker/schedule-v11.test.mjs` (Node 24) prüft zeitliche Kollisionen, ganze/halbe Plätze, Grenzzeiten, Absagen, nicht zugeordnete Felder, CSV-Zuordnung, eine Datenbank-Kollisionsregel und Heimspielübersicht mit Jugend und erster Mannschaft.

Der aktuelle lokale Test war erfolgreich. Live-App, bestehende Datenbank, E-Mail und Telegram wurden nicht verändert.
