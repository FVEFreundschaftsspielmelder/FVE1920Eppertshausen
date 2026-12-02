const MAILBOX = "fve.markus@gmx.de";
const SERVER = Object.freeze({ hostname: "mail.gmx.net", port: 465 });
const SUBJECT = "Neue Freundschaftsspiel-Meldung";
const encoder = new TextEncoder();

function base64Utf8(value) {
  let binary = "";
  for (const byte of encoder.encode(value)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function mimeMessage(fields) {
  const text = Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join("\r\n");
  const body = base64Utf8(text).match(/.{1,76}/g)?.join("\r\n") ?? "";
  return [
    `From: <${MAILBOX}>`,
    `To: <${MAILBOX}>`,
    `Subject: =?UTF-8?B?${base64Utf8(SUBJECT)}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@gmx.de>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
    ".",
    "",
  ].join("\r\n");
}

// Every caller gets a fresh connection. Only port 465 with TLS from the start;
// no plaintext, fallback ports, user-defined recipients, or arbitrary commands.
export async function sendMail(connect, secret, fields, timeoutMs = 20000) {
  if (!secret) throw new Error("SMTP-Konfiguration fehlt");
  const socket = connect(SERVER, { secureTransport: "on" });
  socket.closed?.catch(() => {});
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  const decoder = new TextDecoder();
  let buffer = "";
  let timer;

  async function line() {
    while (true) {
      const end = buffer.indexOf("\n");
      if (end !== -1) {
        const result = buffer.slice(0, end).replace(/\r$/, "");
        buffer = buffer.slice(end + 1);
        if (result.length > 16384) throw new Error("Ungültige SMTP-Antwort");
        return result;
      }
      if (buffer.length > 16384) throw new Error("Ungültige SMTP-Antwort");
      const { value, done } = await reader.read();
      if (done) throw new Error("SMTP-Verbindung beendet");
      buffer += decoder.decode(value, { stream: true });
    }
  }

  async function expect(codes, stage) {
    let responseCode;
    for (let count = 0; count < 100; count++) {
      const match = /^(\d{3})([ -])(?:.*)$/.exec(await line());
      if (!match) throw new Error(`Ungültige SMTP-Antwort: ${stage}`);
      const code = Number(match[1]);
      if (responseCode === undefined) responseCode = code;
      if (code !== responseCode) throw new Error(`Ungültige SMTP-Antwort: ${stage}`);
      if (match[2] === " ") {
        if (!codes.includes(code)) throw new Error(`SMTP abgelehnt: ${stage} (${code})`);
        return;
      }
    }
    throw new Error(`SMTP-Antwort zu lang: ${stage}`);
  }

  async function command(value, codes, stage) {
    await writer.write(encoder.encode(`${value}\r\n`));
    await expect(codes, stage);
  }

  const exchange = async () => {
    await socket.opened;
    await expect([220], "Verbindung");
    await command("EHLO fve-spielmeldungen.ctsksyhdrh.workers.dev", [250], "EHLO");
    await command("AUTH LOGIN", [334], "AUTH");
    await command(base64Utf8(MAILBOX), [334], "Benutzername");
    await command(base64Utf8(secret), [235], "Anmeldung");
    await command(`MAIL FROM:<${MAILBOX}>`, [250], "Absender");
    await command(`RCPT TO:<${MAILBOX}>`, [250, 251], "Empfänger");
    await command("DATA", [354], "DATA");
    await writer.write(encoder.encode(mimeMessage(fields)));
    // Only the final positive response after DATA establishes acceptance.
    await expect([250], "Nachricht");
  };

  try {
    await Promise.race([
      exchange(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("SMTP-Zeitlimit")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    // Close rather than timing out on QUIT after the message was accepted.
    // A failed cleanup must not transform an accepted mail into a retry.
    try { await socket.close(); } catch { /* connection may already be closed */ }
    try { reader.releaseLock(); } catch { /* pending read */ }
    try { writer.releaseLock(); } catch { /* pending write */ }
  }
}
