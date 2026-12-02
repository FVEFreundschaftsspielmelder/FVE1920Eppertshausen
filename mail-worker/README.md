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

## Cloudflare-Vorschautest und Verbindungsdiagnose (02.12.2026)

- Produktions-Bindung `MAIL_RATE_LIMITER` wurde mit `1001`, `5` und `60` eingerichtet und im Dashboard überprüft. Vorherige Worker-Version `1566749a`, Version mit Schutzbindung `ed303b61`. Das bestehende GMX-Secret blieb unverändert. Der öffentliche Worker liefert weiterhin das ursprüngliche `Hello World!`; der neue Versandcode wurde ausschließlich über die geschützte Editor-Vorschau ausgeführt.
- Test des exakt aus dem Entwicklungsstand gebauten Workers: CORS-Preflight `204`; die gekennzeichnete SMTP-Testmeldung und eine automatische Wiederholung der Vorschau ergaben `502`. Kein Versand bestätigt. Posteingang und Spamordner geprüft; keine Testmail angekommen. GMX-Weblogin funktioniert. Keine erneute Mail ohne Absprache.
- Sicherung vor der isolierten Verbindungsdiagnose: `sicherung-vor-gmx-verbindungsdiagnose-20261202T182923Z` auf `b12e882` (remote verifiziert). `smtp-probe-worker.mjs` ist ein reiner Vorschau-Entry für Entwicklungsdiagnostik, **nicht öffentlich bereitstellen**. Er öffnet ausschließlich TLS auf `mail.gmx.net:465`, liest die SMTP-Begrüßung und sendet höchstens `EHLO`. Er nutzt keine Zugangsdaten, keine AUTH-Anweisung und keine Mailkommandos. Die Antwort enthält nur die Phase, einen numerischen SMTP-Code bzw. eine Fehlerkategorie und ggf. ob `AUTH LOGIN` angeboten wird.
- Lokale Regressionstests: **24/24 bestanden**, davon 6 neue Tests für den SMTP-Verbindungsdiagnosepfad; Versandcode und Frontend unverändert. Isolierter Build mit `wrangler deploy smtp-probe-worker.mjs --dry-run` erfolgreich, keine Veröffentlichung.

- Echte Verbindungsdiagnose im geschützten Cloudflare-Editor: `{"ok":true,"stage":"ehlo","code":250,"authLoginAdvertised":true}`. Damit sind TCP/TLS, SMTP-Begrüßung und EHLO zu GMX erfolgreich; der Fehler tritt erst bei der Anmeldung oder danach auf. Kein SMTP-Passwort verwendet, keine Nachricht gesendet.
- Sicherung vor der isolierten Anmeldediagnose: `sicherung-vor-gmx-auth-diagnose-20261202T183415Z` auf `c2310fb` (remote verifiziert). Der separate Preview-Entry `smtp-auth-probe-worker.mjs` prüft ausschließlich die Anmeldung mit dem vorhandenen Cloudflare-Secret, danach wird die Verbindung geschlossen. Der Secret-Wert wird weder gelesen/ausgegeben noch gespeichert; es gibt keine Mailkommandos. Eine lokale Einmal-Sperre und der bestehende Durchsatzbegrenzer (Verbrauch des ganzen Fensters) minimieren automatische Wiederholungen in der Vorschau. Nicht öffentlich bereitstellen. Produktions-Worker und Frontend unverändert.
- Lokale Regressionstests: **29/29 bestanden**, einschließlich 5 neuer Authentifizierungs- und Wiederholungsschutztests. Auth-Diagnose-Build mit `wrangler deploy smtp-auth-probe-worker.mjs --dry-run` erfolgreich. Ein weiterer echter Mailversand erfolgt nicht ohne Absprache.
