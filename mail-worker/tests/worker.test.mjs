import assert from "node:assert/strict";
import test from "node:test";
import { createHandler, FORM_FIELDS } from "../handler.mjs";
import { sendMail } from "../smtp.mjs";

const origin = "https://fvefreundschaftsspielmelder.github.io";
const endpoint = "https://fve-spielmeldungen.ctsksyhdrh.workers.dev/meldung";
const fields = Object.fromEntries(Object.keys(FORM_FIELDS).map((name) => [name, `TEST ${name} äöü`]));
const syntheticSecret = crypto.randomUUID(); // Never uses the actual GMX secret.

function request(options = {}) {
  return new Request(options.url || endpoint, {
    method: options.method || "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
      ...options.headers,
    },
    body: options.method && options.method !== "POST" ? undefined :
      options.raw ?? JSON.stringify(options.fields ?? fields),
  });
}

function environment(limiter = async () => ({ success: true })) {
  return { SITE_ORIGIN: origin, GMX_APP_PASSWORD: syntheticSecret, MAIL_RATE_LIMITER: { limit: limiter } };
}

test("SMTP: TLS, matching mailbox, UTF-8 MIME, final acceptance and cleanup", async () => {
  const fake = smtpServer();
  await sendMail(fake.connect, syntheticSecret, fields);
  assert.equal(fake.closed, true);
  assert.equal(fake.accepted, true);
  assert.equal(fake.commands.length, 8);
});

test("SMTP: rejects an invalid password without sending DATA", async () => {
  const fake = smtpServer({ rejectPassword: true });
  await assert.rejects(() => sendMail(fake.connect, syntheticSecret, fields), /Anmeldung \(535\)/);
  assert.equal(fake.commands.includes("DATA\r\n"), false);
  assert.equal(fake.closed, true);
});

test("SMTP: rejects a message the server does not accept", async () => {
  const fake = smtpServer({ rejectMessage: true });
  await assert.rejects(() => sendMail(fake.connect, syntheticSecret, fields), /Nachricht \(554\)/);
  assert.equal(fake.accepted, false);
  assert.equal(fake.closed, true);
});

test("Worker: valid preflight and no mail", async () => {
  let sends = 0;
  const handle = createHandler(async () => { sends++; });
  const response = await handle(request({ method: "OPTIONS", headers: { "Access-Control-Request-Method": "POST" } }), environment());
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(response.headers.get("Access-Control-Allow-Headers"), "Content-Type");
  assert.equal(sends, 0);
});

test("Worker: 204 only after delivery resolves, all nine fields unchanged", async () => {
  let delivered = false;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const keys = [];
  const handle = createHandler(async (payload, secret) => {
    assert.deepEqual(payload, fields);
    assert.equal(secret === syntheticSecret, true);
    await pending;
    delivered = true;
  });
  let completed = false;
  const result = handle(request(), environment(async ({ key }) => { keys.push(key); return { success: true }; }))
    .then((response) => { completed = true; return response; });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(completed, false);
  assert.equal(delivered, false);
  release();
  const response = await result;
  assert.equal(response.status, 204);
  assert.equal(delivered, true);
  assert.deepEqual(keys, ["client:192.0.2.1", "mail-gesamt"]);
});

test("Worker: SMTP failure never returns 204 or exposes response details", async () => {
  const handle = createHandler(async () => { throw new Error(syntheticSecret); });
  const response = await handle(request(), environment());
  assert.equal(response.status, 502);
  assert.equal((await response.text()).includes(syntheticSecret), false);
});

test("Worker: forbidden origin, path, method, content type or invalid fields cannot send", async () => {
  let sends = 0;
  const handle = createHandler(async () => { sends++; });
  const cases = [
    [request({ headers: { Origin: "https://example.test" } }), 403],
    [request({ url: `${endpoint}/other` }), 404],
    [request({ method: "GET" }), 405],
    [request({ headers: { "Content-Type": "text/plain" } }), 415],
    [request({ fields: { ...fields, extra: "unbekannt" } }), 400],
    [request({ fields: { ...fields, Bemerkung: 123 } }), 400],
    [request({ raw: "{" }), 400],
    [request({ fields: { ...fields, Bemerkung: "x".repeat(2001) } }), 400],
    [request({ raw: "x".repeat(8193) }), 413],
  ];
  for (const [req, expected] of cases) assert.equal((await handle(req, environment())).status, expected);
  assert.equal(sends, 0);
});

test("Worker: fail closed without mandatory binding or secret", async () => {
  let sends = 0;
  const handle = createHandler(async () => { sends++; });
  for (const key of ["GMX_APP_PASSWORD", "MAIL_RATE_LIMITER"]) {
    const env = environment();
    delete env[key];
    assert.equal((await handle(request(), env)).status, 503);
  }
  assert.equal(sends, 0);
});

test("Worker: client and common limits block mail, even across different clients", async () => {
  let sends = 0;
  const handle = createHandler(async () => { sends++; });
  assert.equal((await handle(request(), environment(async () => ({ success: false })))).status, 429);
  const commonLimit = environment(async ({ key }) => ({ success: key !== "mail-gesamt" }));
  assert.equal((await handle(request(), commonLimit)).status, 429);
  assert.equal(sends, 0);
});

function smtpServer(options = {}) {
  const fake = { closed: false, accepted: false, commands: [] };
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let controller;
  const readable = new ReadableStream({ start(c) { controller = c; c.enqueue(encoder.encode("220 mock ready\r\n")); } });
  function answer(value) {
    // Split each response across chunks to model TCP fragmentation.
    controller.enqueue(encoder.encode(value.slice(0, 3)));
    controller.enqueue(encoder.encode(value.slice(3)));
  }
  const writable = new WritableStream({ write(bytes) {
    const value = decoder.decode(bytes);
    const index = fake.commands.push(value) - 1;
    switch (index) {
      case 0:
        assert.match(value, /^EHLO /); answer("250-mock\r\n250 AUTH LOGIN\r\n"); break;
      case 1:
        assert.equal(value, "AUTH LOGIN\r\n"); answer("334 VXNlcm5hbWU6\r\n"); break;
      case 2:
        assert.equal(atob(value.trim()), "fve.markus@gmx.de"); answer("334 UGFzc3dvcmQ6\r\n"); break;
      case 3:
        assert.equal(atob(value.trim()) === syntheticSecret, true);
        answer(options.rejectPassword ? "535 rejected\r\n" : "235 authenticated\r\n"); break;
      case 4:
        assert.equal(value, "MAIL FROM:<fve.markus@gmx.de>\r\n"); answer("250 sender\r\n"); break;
      case 5:
        assert.equal(value, "RCPT TO:<fve.markus@gmx.de>\r\n"); answer("250 recipient\r\n"); break;
      case 6:
        assert.equal(value, "DATA\r\n"); answer("354 send data\r\n"); break;
      case 7: {
        assert.match(value, /\r\n\.\r\n$/);
        assert.match(value, /Content-Transfer-Encoding: base64\r\n/);
        const body = value.split("\r\n\r\n")[1].replace(/\r\n\.\r\n$/, "").replace(/\r\n/g, "");
        const decoded = new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)));
        for (const [key, val] of Object.entries(fields)) assert.ok(decoded.includes(`${key}: ${val}`));
        fake.accepted = !options.rejectMessage;
        answer(options.rejectMessage ? "554 rejected\r\n" : "250 accepted\r\n");
        break;
      }
      default: assert.fail("Unexpected SMTP command");
    }
  } });
  fake.connect = (address, options) => {
    assert.deepEqual(address, { hostname: "mail.gmx.net", port: 465 });
    assert.equal(options.secureTransport, "on");
    return { readable, writable, opened: Promise.resolve(), closed: Promise.resolve(), close: async () => {
      fake.closed = true;
      try { controller.close(); } catch { /* already closed */ }
    } };
  };
  return fake;
}
