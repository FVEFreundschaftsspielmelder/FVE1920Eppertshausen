import assert from "node:assert/strict";
import test from "node:test";
import { createAuthProbeHandler, probeSmtp, probeSmtpAuthentication } from "../smtp-probe.mjs";

function server(greeting, ehlo, connectError = null) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const result = { writes: [], closed: false };
  let controller;
  const readable = new ReadableStream({ start(c) {
    controller = c;
    if (greeting) c.enqueue(encoder.encode(greeting));
  } });
  const writable = new WritableStream({ write(bytes) {
    result.writes.push(decoder.decode(bytes));
    const response = Array.isArray(ehlo) ? ehlo[result.writes.length - 1] : ehlo;
    if (response) controller.enqueue(encoder.encode(response));
  } });
  result.connect = (address, options) => {
    assert.deepEqual(address, { hostname: "mail.gmx.net", port: 465 });
    assert.equal(options.secureTransport, "on");
    return {
      opened: connectError ? Promise.reject(new Error(connectError)) : Promise.resolve(),
      closed: Promise.resolve(), readable, writable,
      close: async () => { result.closed = true; controller.close(); },
    };
  };
  return result;
}

test("successful connection and EHLO only, no login or mail command", async () => {
  const fake = server("220 ready\r\n", "250-server\r\n250 AUTH LOGIN PLAIN\r\n");
  assert.deepEqual(await probeSmtp(fake.connect), { ok: true, stage: "ehlo", code: 250, authLoginAdvertised: true });
  assert.deepEqual(fake.writes, ["EHLO fve-spielmeldungen.ctsksyhdrh.workers.dev\r\n"]);
  assert.equal(fake.closed, true);
});

test("missing AUTH LOGIN advertisement is reported without authentication", async () => {
  const fake = server("220 ready\r\n", "250 AUTH PLAIN\r\n");
  assert.deepEqual(await probeSmtp(fake.connect), { ok: true, stage: "ehlo", code: 250, authLoginAdvertised: false });
  assert.equal(fake.writes.length, 1);
});

test("connect failure reports only category and stage", async () => {
  const fake = server(null, null, "proxy request failed, cannot connect to requested address");
  assert.deepEqual(await probeSmtp(fake.connect), { ok: false, stage: "connect", kind: "connection-blocked" });
  assert.deepEqual(fake.writes, []);
  assert.equal(fake.closed, true);
});

test("SMTP greeting rejection stops before any command", async () => {
  const fake = server("554 access denied\r\n", null);
  assert.deepEqual(await probeSmtp(fake.connect), { ok: false, stage: "greeting", code: 554 });
  assert.deepEqual(fake.writes, []);
});

test("EHLO rejection reports only the numeric SMTP status", async () => {
  const fake = server("220 ready\r\n", "550 policy rejected\r\n");
  assert.deepEqual(await probeSmtp(fake.connect), { ok: false, stage: "ehlo", code: 550 });
  assert.equal(fake.writes.length, 1);
});

test("greeting timeout closes the connection without transmitting credentials", async () => {
  const fake = server(null, null);
  assert.deepEqual(await probeSmtp(fake.connect, 10), { ok: false, stage: "greeting", kind: "timeout" });
  assert.deepEqual(fake.writes, []);
  assert.equal(fake.closed, true);
});

test("authentication accepted, close without sending any mail", async () => {
  const secret = crypto.randomUUID();
  const fake = server("220 ready\r\n", ["250 AUTH LOGIN\r\n", "334 username\r\n", "334 password\r\n", "235 accepted\r\n"]);
  assert.deepEqual(await probeSmtpAuthentication(fake.connect, secret), { ok: true, stage: "auth-password", code: 235 });
  assert.equal(fake.writes.length, 4);
  assert.equal(fake.writes[1], "AUTH LOGIN\r\n");
  assert.equal(atob(fake.writes[3].trim()) === secret, true);
  assert.equal(fake.closed, true);
});

test("authentication rejection returns only SMTP code and no mail", async () => {
  const fake = server("220 ready\r\n", ["250 AUTH LOGIN\r\n", "334 username\r\n", "334 password\r\n", "535 rejected\r\n"]);
  const result = await probeSmtpAuthentication(fake.connect, crypto.randomUUID());
  assert.deepEqual(result, { ok: false, stage: "auth-password", code: 535 });
  assert.equal(fake.writes.length, 4);
  assert.equal(fake.closed, true);
});

test("authentication probe fails before connecting when missing secret", async () => {
  assert.deepEqual(await probeSmtpAuthentication(() => assert.fail("must not connect"), undefined), { ok: false, stage: "configuration", kind: "missing-secret" });
});

test("authentication endpoint is preview-only by convention, guarded against repeated invocation", async () => {
  let calls = 0;
  const handler = createAuthProbeHandler(async () => { calls++; return { ok: true, stage: "auth-password", code: 235 }; });
  const secret = crypto.randomUUID();
  const env = { GMX_APP_PASSWORD: secret, MAIL_RATE_LIMITER: { limit: async ({ delta }) => { assert.equal(delta, 5); return { success: true }; } } };
  const url = "https://example.test/diagnose-gmx-auth";
  assert.equal((await handler(new Request("https://example.test/"), env)).status, 404);
  assert.equal((await handler(new Request(url, { method: "POST" }), env)).status, 404);
  assert.equal((await handler(new Request(url), env)).status, 200);
  assert.equal((await handler(new Request(url), env)).status, 429);
  assert.equal(calls, 1);
});

test("authentication probe does not run with a rejected or missing rate limiter", async () => {
  const req = new Request("https://example.test/diagnose-gmx-auth");
  const noAuth = async () => assert.fail("must not authenticate");
  const secret = crypto.randomUUID();
  assert.equal((await createAuthProbeHandler(noAuth)(req, { GMX_APP_PASSWORD: secret })).status, 503);
  assert.equal((await createAuthProbeHandler(noAuth)(req, { GMX_APP_PASSWORD: secret, MAIL_RATE_LIMITER: { limit: async () => ({ success: false }) } })).status, 429);
});
