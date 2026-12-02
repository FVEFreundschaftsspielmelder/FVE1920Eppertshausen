export const FORM_FIELDS = Object.freeze({
  Mannschaft: 120,
  Klassenleiter: 120,
  Datum: 32,
  Uhrzeit: 32,
  Spielort: 200,
  Gastmannschaft: 200,
  Spieltyp: 120,
  Spieleranzahl: 32,
  Bemerkung: 2000,
});

const MAX_BODY_BYTES = 8192;

function reply(status, message, origin = null, extraHeaders = {}) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...extraHeaders,
  });
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  if (message !== null) headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(message, { status, headers });
}

async function readJson(request) {
  const length = request.headers.get("Content-Length");
  if (length !== null && Number(length) > MAX_BODY_BYTES) {
    return { status: 413 };
  }
  if (!request.body) return { status: 400 };
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return { status: 413 };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return { status: 400 };
    const names = Object.keys(FORM_FIELDS);
    if (Object.keys(data).length !== names.length) return { status: 400 };
    const fields = {};
    for (const name of names) {
      const value = data[name];
      if (!Object.hasOwn(data, name) || typeof value !== "string" ||
          value.length > FORM_FIELDS[name] || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
        return { status: 400 };
      }
      fields[name] = value;
    }
    return { fields };
  } catch {
    return { status: 400 };
  } finally {
    reader.releaseLock();
  }
}

export function createHandler(deliver) {
  return async function handle(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/meldung") return reply(404, "Nicht gefunden");

    const origin = request.headers.get("Origin");
    if (!env.SITE_ORIGIN || origin !== env.SITE_ORIGIN) {
      return reply(403, "Unzulässige Herkunft");
    }

    if (request.method === "OPTIONS") {
      if (request.headers.get("Access-Control-Request-Method") !== "POST") {
        return reply(405, "Methode nicht erlaubt", origin, { Allow: "POST, OPTIONS" });
      }
      return reply(204, null, origin, {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      });
    }
    if (request.method !== "POST") {
      return reply(405, "Methode nicht erlaubt", origin, { Allow: "POST, OPTIONS" });
    }
    if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reply(415, "JSON erforderlich", origin);
    }

    // Fail closed: never attempt mail without the secret AND mandatory rate limiter.
    if (!env.GMX_APP_PASSWORD || !env.MAIL_RATE_LIMITER ||
        typeof env.MAIL_RATE_LIMITER.limit !== "function") {
      return reply(503, "Versand derzeit nicht verfügbar", origin);
    }
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (!clientIp) return reply(403, "Anfrage nicht zulässig", origin);

    const parsed = await readJson(request);
    if (parsed.status) {
      return reply(parsed.status, parsed.status === 413 ? "Meldung zu groß" : "Ungültige Meldung", origin);
    }

    try {
      // Cloudflare supplies CF-Connecting-IP. The common key also limits mail
      // volume per Cloudflare location, not only per client. This is NOT login.
      const individual = await env.MAIL_RATE_LIMITER.limit({ key: `client:${clientIp}` });
      if (individual.success !== true) {
        return reply(429, "Zu viele Meldungen; bitte später erneut versuchen", origin, { "Retry-After": "60" });
      }
      const common = await env.MAIL_RATE_LIMITER.limit({ key: "mail-gesamt" });
      if (common.success !== true) {
        return reply(429, "Zu viele Meldungen; bitte später erneut versuchen", origin, { "Retry-After": "60" });
      }
    } catch {
      return reply(503, "Versand derzeit nicht verfügbar", origin);
    }

    try {
      await deliver(parsed.fields, env.GMX_APP_PASSWORD);
      return reply(204, null, origin);
    } catch {
      // No SMTP credentials, response text or form contents in public errors/logs.
      return reply(502, "Mailserver hat den Versand nicht bestätigt", origin);
    }
  };
}
