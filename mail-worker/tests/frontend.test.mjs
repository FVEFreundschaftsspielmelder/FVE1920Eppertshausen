import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Script, createContext } from "node:vm";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const fullScript = html.match(/<script>([\s\S]*)<\/script>/)[1];
new Script(fullScript); // Verify the whole page's JavaScript still parses.
const source = html.slice(html.indexOf("async function saveReport"), html.indexOf("function markDone"));
const values = {
  team: "TEST-Mannschaft", date: "2026-12-02", time: "18:30", venue: "Testplatz",
  opponent: "TEST – kein echtes Spiel", type: "Testtyp", players: "9", note: "TEST – nicht bearbeiten",
};
const expected = {
  Mannschaft: values.team, Klassenleiter: "TEST-Klassenleitung", Datum: values.date, Uhrzeit: values.time,
  Spielort: values.venue, Gastmannschaft: values.opponent, Spieltyp: values.type,
  Spieleranzahl: values.players, Bemerkung: values.note,
};

function harness(respond) {
  const button = { disabled: false, textContent: "Spiel melden" };
  const inputs = Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { value }]));
  const alerts = [];
  const redirects = [];
  const calls = [];
  let timeoutCallback;
  let timeoutCleared = false;
  const context = createContext({
    AbortController, leaders: { [values.team]: expected.Klassenleiter },
    document: {
      querySelector(selector) { assert.equal(selector, '#trainer button[onclick="saveReport()"]'); return button; },
      getElementById(id) { return inputs[id]; },
    },
    fetch(url, options) { calls.push({ url, options }); return respond(options); },
    setTimeout(callback, ms) { assert.equal(ms, 25000); timeoutCallback = callback; return 1; },
    clearTimeout(id) { assert.equal(id, 1); timeoutCleared = true; },
    alert(message) { alerts.push(message); },
    window: { location: { assign(path) { redirects.push(path); } } },
  });
  new Script(source).runInContext(context);
  return {
    send: () => context.saveReport(), button, inputs, alerts, redirects, calls,
    timeout: () => timeoutCallback(), cleared: () => timeoutCleared,
  };
}

test("All nine fields POST to the Worker; navigation only after HTTP 204", async () => {
  let finish;
  const h = harness(() => new Promise(resolve => { finish = resolve; }));
  const pending = h.send();
  assert.equal(h.button.disabled, true);
  assert.deepEqual(h.redirects, []);
  assert.equal(h.calls.length, 1);
  const { url, options } = h.calls[0];
  assert.equal(url, "https://fve-spielmeldungen.ctsksyhdrh.workers.dev/meldung");
  assert.equal(options.method, "POST");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(options.body), expected);
  finish({ status: 204 });
  await pending;
  assert.deepEqual(h.redirects, ["danke.html"]);
  assert.deepEqual(h.alerts, []);
  assert.equal(h.cleared(), true);
});

for (const status of [200, 400, 403, 429, 502, 503]) {
  test(`HTTP ${status} leaves inputs, does not navigate and re-enables button`, async () => {
    const h = harness(async () => ({ status }));
    await h.send();
    assert.deepEqual(h.redirects, []);
    assert.equal(h.alerts.length, 1);
    assert.equal(h.button.disabled, false);
    assert.equal(h.button.textContent, "Spiel melden");
    assert.deepEqual(Object.fromEntries(Object.entries(h.inputs).map(([id, field]) => [id, field.value])), values);
    assert.equal(h.cleared(), true);
  });
}

test("Network failure keeps input and lets user try again", async () => {
  const h = harness(async () => { throw new Error("offline"); });
  await h.send();
  assert.deepEqual(h.redirects, []);
  assert.equal(h.alerts.length, 1);
  assert.equal(h.button.disabled, false);
  assert.deepEqual(Object.fromEntries(Object.entries(h.inputs).map(([id, field]) => [id, field.value])), values);
});

test("Timeout and repeated click during request do not create a success or duplicate POST", async () => {
  const h = harness(options => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
  }));
  const send = h.send();
  await h.send();
  assert.equal(h.calls.length, 1);
  h.timeout();
  await send;
  assert.deepEqual(h.redirects, []);
  assert.equal(h.alerts.length, 1);
  assert.equal(h.button.disabled, false);
});
