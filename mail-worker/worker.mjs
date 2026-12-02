import { connect } from "cloudflare:sockets";
import { createHandler } from "./handler.mjs";
import { sendMail } from "./smtp.mjs";

export default {
  fetch: createHandler((fields, secret) => sendMail(connect, secret, fields)),
};
