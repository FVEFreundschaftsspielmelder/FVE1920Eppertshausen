# FVE Freundschaftsspiel-Melder – GMX-Versand

## Stand 02.12.2026

- Ausgangspunkt: `entwicklung-login` und `main` auf `c72c58a`; Sicherung vor der Änderung: `sicherung-vor-gmx-neu-20261202T171850Z` (remote verifiziert).
- Worker: `fve-spielmeldungen`, JSON-POST an `/meldung`, Browser-Preflight für die bestehende GitHub-Pages-Origin.
- SMTP an GMX über TLS ab Verbindungsbeginn (Port 465). Absender und Empfänger sind fest vorgegeben. `204` erst nach der abschließenden SMTP-Annahme (`250` nach DATA), sonst Fehler.
- `GMX_APP_PASSWORD` ausschließlich als vorhandenes Cloudflare-Secret verwalten. Keine geheimen Werte in Dateien, Logs, GitHub oder Frontend.
- `MAIL_RATE_LIMITER`: Namespace `1001`, fünf Anfragen pro 60 Sekunden. Fehlende Bindung oder fehlendes Secret verhindern den Versand. Begrenzung sowohl je Client als auch mit einem gemeinsamen Schlüssel für Mailvolumen pro Cloudflare-Standort; keine frei wählbare Empfängeradresse, kein Zugriff auf beliebige SMTP-Kommandos. Anfrage max. 8 KiB, exakt neun Textfelder mit Längenbegrenzung.

## Verifikation ohne echte Mail

`node --test mail-worker/tests/worker.test.mjs` (vom Repository-Stamm): **9/9 bestanden**. Simuliert: TLS-Verbindungsparameter, SMTP-Anmeldung, gültige und abgelehnte Nachricht, falsches Passwort, UTF-8-Daten, CORS-Preflight, Erfolg erst nach Mailannahme, Fehlerstatus, Origin-/Methoden-/Schema-/Größenprüfung, fehlende Konfiguration und Rate-Limits.

`npx --yes wrangler@latest deploy --dry-run --outdir <temporärer-Ordner>` (im Verzeichnis `mail-worker`): **bestanden**, Wrangler 4.170.0. Ausgabe bestätigte beide Bindungen (`MAIL_RATE_LIMITER`, `SITE_ORIGIN`), **keine Bereitstellung**.

## Frontend-Anbindung (Entwicklungsbranch)

Sicherung vor der Anbindung: `sicherung-vor-frontend-gmx-20261202T172454Z` auf Worker-Commit `b0cf85b` (remote verifiziert). Ausschließlich `saveReport()` in `index.html` geändert. Der Code vor und nach dieser Funktion ist byteidentisch, einschließlich CRLF-Zeilenenden; Login, Design, Adminbereich und `danke.html` wurden nicht geändert. Alle neun bisherigen Felder werden als JSON an den Worker gesendet. Nur HTTP 204 führt zu `danke.html`. Bei Fehler/Timeout bleiben die Eingaben erhalten; der Sendebutton wird wieder freigegeben. Keine FormSubmit-Übermittlung im Entwicklungsstand.

`node --test mail-worker/tests/*.test.mjs`: **18/18 bestanden**, inklusive 9 Frontend-Tests (korrektes JSON, 204, 200/4xx/5xx, Netzwerkfehler und Timeout). Alle Szenarien nutzen Mocks; kein echter Versand und keine Veröffentlichung. Die noch aktive Worker-Fassung antwortete beim öffentlichen GET weiterhin mit `Hello World!`.

## Vor Aktivierung

1. Im Cloudflare-Konto die vorhandenen Produktions-Einstellungen prüfen, insbesondere nur die Existenz des Secrets `GMX_APP_PASSWORD` (nicht den Wert).
2. Aktivierung ausdrücklich freigeben lassen. Das Rate-Limit ist pro Cloudflare-Standort und nähert Zähler nur an; eine Origin-Prüfung ist keine Anmeldung. Rate-Limits und fester Empfänger begrenzen Missbrauch, verhindern ihn aber nicht vollständig. Für einen dauerhaft öffentlichen Melde-Endpunkt ist zusätzlich ein serverseitig kontrollierter Anti-Bot-Schutz (z. B. Cloudflare Turnstile) empfehlenswert. Die vorhandenen Website-Zugänge werden in dieser Versandumstellung nicht verändert.
3. Nach Freigabe und Aktivierung genau einen eindeutig als Test markierten Versand prüfen; SMTP-Annahme ist nicht gleich tatsächlicher Posteingang. GMX-Erreichbarkeit, Anmeldung und Posteingang sind noch nicht live bestätigt.
4. GitHub Pages bleibt bis zur ausdrücklichen Freigabe auf `main`; keine externe Veröffentlichung aus einem Entwicklungscommit.
