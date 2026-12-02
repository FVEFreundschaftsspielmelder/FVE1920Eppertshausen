import assert from "node:assert/strict";
import test from "node:test";
import { probeSmtp } from "../smtp-probe.mjs";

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
    if (ehlo) controller.enqueue(encoder.encode(ehlo));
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
