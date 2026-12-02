// Isolated development diagnostics. No MAIL, RCPT or DATA in either probe.
// The optional authentication test uses only the existing runtime secret.
// These probes must only be invoked through the authenticated editor preview.
const SERVER = Object.freeze({ hostname: "mail.gmx.net", port: 465 });
const EHLO = "EHLO fve-spielmeldungen.ctsksyhdrh.workers.dev\r\n";
const MAILBOX = "fve.markus@gmx.de";

function category(error) {
  const message = String(error?.message ?? "").toLowerCase();
  if (/zeitlimit|timed? out|timeout/.test(message)) return "timeout";
  if (/prohibit|denied|blocked|not permitted|not allowed|proxy request failed/.test(message)) return "connection-blocked";
  if (/refused|econnrefused/.test(message)) return "connection-refused";
  if (/certificate|tls|ssl|handshake/.test(message)) return "tls";
  if (/dns|resolve|enotfound/.test(message)) return "dns";
  if (/closed|ended|beendet|reset/.test(message)) return "connection-closed";
  if (/invalid|ungültig|zu lang/.test(message)) return "invalid-reply";
  return "other";
}

export function probeSmtp(connect, timeoutMs = 10000) {
  return inspect(connectionOnly(), connect, timeoutMs);
}

function connectionOnly() { return { authenticate: false }; }

export function probeSmtpAuthentication(connect, secret, timeoutMs = 10000) {
  if (typeof secret !== "string" || secret.length === 0) {
    return Promise.resolve({ ok: false, stage: "configuration", kind: "missing-secret" });
  }
  return inspect({ authenticate: true, secret }, connect, timeoutMs);
}

function base64Utf8(value) {
  let binary = "";
  for (const byte of new TextEncoder().encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function inspect(options, connect, timeoutMs) {
  let socket, reader, writer, timer;
  let stage = "connect";
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const readLine = async () => {
    while (true) {
      const end = buffer.indexOf("\n");
      if (end >= 0) {
        const line = buffer.slice(0, end).replace(/\r$/, "");
        buffer = buffer.slice(end + 1);
        if (line.length > 4096) throw new Error("SMTP-Antwort zu lang");
        return line;
      }
      if (buffer.length > 4096) throw new Error("SMTP-Antwort zu lang");
      const part = await reader.read();
      if (part.done) throw new Error("SMTP-Verbindung beendet");
      buffer += decoder.decode(part.value, { stream: true });
    }
  };

  const readReply = async () => {
    let code;
    const messages = [];
    for (let i = 0; i < 50; i++) {
      const m = /^(\d{3})([ -])(.*)$/.exec(await readLine());
      if (!m) throw new Error("Ungültige SMTP-Antwort");
      const current = Number(m[1]);
      if (code !== undefined && code !== current) throw new Error("Ungültige SMTP-Antwort");
      code = current;
      messages.push(m[3]);
      if (m[2] === " ") return { code, messages };
    }
    throw new Error("SMTP-Antwort zu lang");
  };

  const exchange = async () => {
    socket = connect(SERVER, { secureTransport: "on" });
    socket.closed?.catch(() => {});
    await socket.opened;
    stage = "greeting";
    reader = socket.readable.getReader();
    const greeting = await readReply();
    if (greeting.code !== 220) return { ok: false, stage, code: greeting.code };

    stage = "ehlo";
    writer = socket.writable.getWriter();
    await writer.write(new TextEncoder().encode(EHLO));
    const reply = await readReply();
    if (reply.code !== 250) return { ok: false, stage, code: reply.code };
    const authLoginAdvertised = reply.messages.some((line) => /^AUTH(?:[ =])(?:.*\s)?LOGIN(?:\s|$)/i.test(line));
    if (!options.authenticate) return { ok: true, stage: "ehlo", code: 250, authLoginAdvertised };
    if (!authLoginAdvertised) return { ok: false, stage: "auth-capability", code: 250 };

    async function command(value, expected, nextStage) {
      stage = nextStage;
      await writer.write(new TextEncoder().encode(value + "\r\n"));
      const response = await readReply();
      return { ok: response.code === expected, stage, code: response.code };
    }

    const auth = await command("AUTH LOGIN", 334, "auth-command");
    if (!auth.ok) return auth;
    const username = await command(base64Utf8(MAILBOX), 334, "auth-username");
    if (!username.ok) return username;
    // Nothing after password acceptance: close without MAIL FROM, RCPT or DATA.
    return await command(base64Utf8(options.secret), 235, "auth-password");
  };

  try {
    return await Promise.race([
      exchange(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Zeitlimit")), timeoutMs);
      }),
    ]);
  } catch (error) {
    // No raw socket errors, credentials, SMTP response text, or partner data.
    return { ok: false, stage, kind: category(error) };
  } finally {
    clearTimeout(timer);
    try { await socket?.close(); } catch { /* already closed */ }
    try { reader?.releaseLock(); } catch { /* pending read */ }
    try { writer?.releaseLock(); } catch { /* pending write */ }
  }
}

// Only for the private editor preview. Use an isolate-local latch AND the
// existing five-per-minute rate limiter (consume the whole window in one call)
// so the preview's automatic requests do not cause repeated login attempts.
export function createAuthProbeHandler(authenticate) {
  let attempted = false;
  const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  return async (request, env) => {
    if (request.method !== "GET" || new URL(request.url).pathname !== "/diagnose-gmx-auth") {
      return new Response("Not found", { status: 404 });
    }
    if (attempted) return json({ ok: false, stage: "guard", kind: "already-attempted" }, 429);
    if (!env.GMX_APP_PASSWORD || typeof env.MAIL_RATE_LIMITER?.limit !== "function") {
      return json({ ok: false, stage: "configuration", kind: "missing-binding" }, 503);
    }
    attempted = true;
    try {
      const allowed = await env.MAIL_RATE_LIMITER.limit({ key: "diagnostic-auth-20261202", delta: 5 });
      if (allowed.success !== true) return json({ ok: false, stage: "guard", kind: "rate-limit" }, 429);
    } catch { return json({ ok: false, stage: "guard", kind: "rate-limit-unavailable" }, 503); }
    return json(await authenticate(env.GMX_APP_PASSWORD));
  };
}
