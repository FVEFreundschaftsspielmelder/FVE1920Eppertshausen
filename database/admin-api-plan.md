# Dashboard API

All admin endpoints require server-side authentication; never embed an admin secret in GitHub Pages. Use a short-lived authenticated session or a separately protected admin application. CORS is not authentication.

- GET /admin/reports: paginated records, filter by match year, team and status.
- PATCH /admin/reports/:id: validated status and notes; atomically append status history when status changes.
- GET /admin/statistics: counts by match year, team and status; separate submission-year counts using created_at.
- Export: authenticated CSV with spreadsheet formula injection protection.
- Archive/restore: soft deletion via deleted_at; no public read endpoints.

Keep /meldung compatible with the existing form. Existing browser-only records require a separate reviewed migration. Test unauthorized access, valid submissions, status transitions and notification failures before publishing.
