// DEVELOPMENT ONLY. Never deploy this entrypoint publicly.
import { connect } from "cloudflare:sockets";
import { probeSmtp } from "./smtp-probe.mjs";

export default {
  async fetch(request) {
    if (request.method !== "GET" || new URL(request.url).pathname !== "/diagnose-gmx") {
      return new Response("Not found", { status: 404 });
    }
    return Response.json(await probeSmtp(connect), { headers: { "Cache-Control": "no-store" } });
  },
};
