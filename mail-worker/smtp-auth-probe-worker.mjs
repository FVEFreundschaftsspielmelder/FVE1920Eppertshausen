// DEVELOPMENT ONLY. Never deploy publicly. No mail sending is possible.
import { connect } from "cloudflare:sockets";
import { createAuthProbeHandler, probeSmtpAuthentication } from "./smtp-probe.mjs";

export default {
  fetch: createAuthProbeHandler((secret) => probeSmtpAuthentication(connect, secret)),
};
