// Isolated development diagnostic: no credentials, AUTH, MAIL, RCPT or DATA.
// It must only be invoked through the authenticated Cloudflare editor preview.
const SERVER = Object.freeze({ hostname: "mail.gmx.net", port: 465 });
const EHLO = "EHLO fve-spielmeldungen.ctsksyhdrh.workers.dev\r\n";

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

export async function probeSmtp(connect, timeoutMs = 10000) {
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
    return { ok: true, stage: "ehlo", code: 250, authLoginAdvertised };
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
