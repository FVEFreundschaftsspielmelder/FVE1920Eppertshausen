# FVE Live-Center – Konzept und Machbarkeitsprüfung

Status: isolierter Prototyp. Die produktive Version 10.0, die Live-Datenbank und ihre Benachrichtigungen bleiben unverändert.

## Zielbild
Ein öffentlich lesbares Live-Center mit Ansetzungen und Ergebnissen aller Mannschaften, plus geschützter Reporter-Arbeitsbereich. Der Kalender aus Version 11 liefert Begegnungs-IDs. Offizielle Importe nur aus einem erlaubten, verifizierten Export oder einer autorisierten Schnittstelle; bis dahin manuelle Anlage durch die Vereinsadministration. Der Prototyp verwendet ausschließlich fiktive Spiele und lokale Zustände.

## Empfohlene technische Architektur
- GitHub Pages/PWA: bestehendes Frontend, eigener Live-Bereich, responsiver Ticker und Opt-in-Einstellungen. Service Worker erweitert um push und notificationclick; niemals Zugangstokens oder geschützte Daten cachen.
- Cloudflare Worker: öffentliche Lese-API mit begrenzten Spielinformationen; jede Schreiboperation verlangt eine eigene serverseitige Sitzung und eine auf Begegnung/Ereignis begrenzte Berechtigung. Der bisherige rein clientseitige Trainer-Login genügt dafür nicht.
- D1: Live-Begegnungen, unveränderbares Ereignisprotokoll, Spielrevision, Reporterfreigaben, Gerätesubscriptions (als sensible Daten), Benachrichtigungsfilter und Zustell-Outbox. Keine Kontaktdaten oder Geheimnisse in GitHub.
- Live-Aktualisierung: zunächst bedarfsabhängige Aktualisierung bei geöffnetem Live-Center; für echte sofortige Verteilung ein separater SQLite Durable Object/WebSocket mit Hibernation je Begegnung. Nach Bestätigung in D1 wird die neue Revision an verbundene Geräte gesendet. Bei Wiederverbindung muss die letzte Revision nachgeladen werden.
- Push: Standard-Web-Push mit serverseitigen VAPID-Schlüsseln und Service Worker. Auf iPhones benötigt Web Push eine installierte Home-Screen-Web-App (iOS/iPadOS 16.4+) und ausdrückliche Geräteerlaubnis. Auf Android können unterstützte Browser Push ebenfalls nach Zustimmung zustellen. Nur bestätigte Ereignisse in die Outbox aufnehmen; je Gerät die eigenen Team-, Ereignis- und Stummfilter auswerten. Kleine Zustellbatches, Rate-Limits, Entfernen dauerhaft ungültiger Subscriptions, keine doppelten Zustellungen pro Ereignis/Empfänger soweit möglich. Der Prototyp verschickt keine realen Nachrichten.

## Rollen und Zustände
Fan: lesen, folgen, Benachrichtigungen je Gerät steuern; niemals Spielstand ändern.
Reporter: zeitlich begrenzte Freigabe für konkrete Begegnungen, optional durch einen dafür berechtigten Trainer delegiert. Individuelle Identität statt gemeinsamer Zugangsdaten. Einladung einmalig, ablaufend, widerrufbar.
Trainer: eigene Mannschaften verwalten, für zugewiesene Spiele Reporter nominieren; keine globalen Admin-Rechte.
Vereinsadministration: Reporterfreigaben, Sperren, Korrekturen und Protokoll, inklusive Nachvollziehbarkeit.

Spielzustände: geplant → live → Halbzeit → live → beendet. Ereignisänderungen validieren; eine Korrektur fügt ein neues Ereignis hinzu, das den ursprünglichen Eintrag referenziert. Keine nachträgliche stille Löschung.

## Konsistenz und Missbrauchsschutz
- Server entscheidet, ob ein Spiel/eine Aktion zulässig ist. Demo-Rollen sind ausdrücklich keine Sicherheitsfunktion.
- Client sendet eindeutigen Idempotenzschlüssel und erwartete Spielrevision. D1-Transaktion aktualisiert Revision, Ereignis und Outbox atomar; doppelte Schlüssel werden nicht erneut angewendet. Veraltete Revisionen werden neu geladen.
- Pro Begegnung/Reporter angemessene Wiederholungs- und Durchsatzgrenzen, um versehentliche Doppeltaps zu vermeiden; bei legitimen schnell aufeinanderfolgenden Toren steht eine geprüfte Korrektur zur Verfügung.
- Korrekturen und Sperren protokollieren (Zeit, autorisierter Autor, alter/neuer Zustand, Grund).
- Torschützen im Jugendbereich standardmäßig weglassen; personenbezogene Angaben erst nach Vereinsprüfung und entsprechender Freigabe aktivieren. Öffentlicher Ticker benötigt keine privaten Trainer-/Elterndaten.
- Bei fehlender Verbindung keine stillschweigenden Torbuchungen. Anzeige klar als offline/veraltet markieren; beim Wiederverbinden Stand neu abfragen.
- Push standardmäßig aus; Nutzer dürfen einzelne Teams oder Ereignisse sowie einzelne Spiele stummschalten und jederzeit komplett widerrufen. Kein Push-Spam durch Wiederholungen, keine Nachrichten bei stummgeschalteten Spielen.

## Kosten & Grenzen
Cloudflare Workers Free bietet laut aktueller Dokumentation 100.000 Anfragen/Tag, 10 ms CPU pro Aufruf und 50 Subrequests pro Anfrage. D1 hat ebenfalls Tagesgrenzen. SQLite Durable Objects sind im kostenlosen Tarif verfügbar, mit eigenen Grenzen. Das ist bei moderatem Vereinsbetrieb plausibel, aber nicht pauschal garantiert; Verbrauch messen, Push-Fanout begrenzen und bei Erreichen der Gratisgrenzen keine automatisch kostenpflichtige Umstellung vornehmen. Ein App-Store-Abonnement ist für Web Push in der installierten PWA nicht erforderlich.

Referenzen: https://developers.cloudflare.com/workers/platform/limits/ ; https://developers.cloudflare.com/d1/reference/faq/ ; https://developers.cloudflare.com/durable-objects/platform/pricing/ ; https://developers.cloudflare.com/durable-objects/best-practices/websockets/ ; https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/

## Umsetzung in kontrollierten Schritten
1. Interaktive UI-Vorschau mit fiktiven Daten (fertig). Rollenumschaltung, Ticker, Tore, Zustände, Korrektur, Sperre und simulierte Push-Filter.
2. Kalender- und Datenmodell mit isoliertem D1-Testbestand verknüpfen; Importquelle und Platzbelegung getrennt fertigstellen.
3. Serverseitige individuelle Reporteridentitäten und Einladungs-/Widerrufsfluss; essentielle Berechtigungstests und konkurrierende Ereignisse prüfen.
4. Live-Übertragung und Wiederverbindung auf zwei Testgeräten; keine Produktionsdaten.
5. Web Push auf iPhone und Android in isolierter Testumgebung: Zustimmung, Team-/Ereignisfilter, Stumm, Korrekturen, widerrufene Abos. Erst dann echte Push-Zustellung aktivieren.
6. Produktivfreigabe nach Nutzerabnahme, Backup vor Migration und separatem Deployment.

Der erste Prototyp ist selbstständig in `live-center-preview.html` enthalten, ohne Netzwerkzugriff oder echte Push-Berechtigung. Keine produktive Migration oder Veröffentlichung.
