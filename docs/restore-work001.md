# Wiederherstellungspunkt – Arbeitsauftrag 001

Stand vor der Umsetzung: 03.12.2026.

| Bereich | Sicherungszweig | Commit |
| --- | --- | --- |
| Produktion (`main`) | `backup-main-before-v11-work001` | `d40ffe1ba5d505a90ccc41bee63d100e877323f8` |
| Entwicklung (`matchcenter-11-preview`) | `backup-preview-before-v11-work001` | `32c2e4f4485481ddd33d7567f01b3f3ba486b2a8` |
| Live-Center-Design | `live-center-preview` | `d7516c5762b16e9bee09c87fa28c18aefc025b14` |

Die Sicherungszweige sind auf GitHub bestätigt. Die lokale Arbeitskopie war vor der Änderung sauber; nicht übermittelte Änderungen auf anderen Geräten sind nicht erfasst. Die vorhandenen Datenbank-Schemata und Konfigurationen sind in den Sicherungszweigen enthalten. Die produktive D1-Datenbank, Worker-Einstellungen und Secrets werden weder geändert noch exportiert. Es findet kein Deployment statt.

Zur Wiederherstellung die betreffende Sicherungsbranch als Grundlage einer neuen Arbeitsbranch wählen. Die Produktivbranch nicht ohne Freigabe umstellen.
