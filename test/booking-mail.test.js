const test = require("node:test");
const assert = require("node:assert/strict");
const { bookingMailTransport } = require("../helpers/booking-mail");

test("send PDFs through HTTPS with a stable retry key and no SMTP fallback on errors", async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  const smtp = {};
  assert.equal(bookingMailTransport(smtp), smtp);
  process.env.RESEND_API_KEY = "mock";
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    if (calls.length === 1) throw new Error("timeout");
    if (calls.length === 2) return Response.json({ id: "sent" });
    return Response.json({ name: "validation_error" }, { status: 422 });
  });
  const mail = { to: "one@example.test", bcc: ["two@example.test"], subject: "Tickets",
    html: "<p>Attached</p>", attachments: [{ filename: "ticket.pdf", content: Buffer.from("%PDF-"), contentType: "application/pdf" }] };
  const transport = bookingMailTransport(smtp);
  assert.equal((await transport.sendMail(mail)).messageId, "sent");
  assert.equal(calls[1].url, "https://api.resend.com/emails");
  assert.equal(calls[0].headers["Idempotency-Key"], calls[1].headers["Idempotency-Key"]);
  const data = JSON.parse(calls[1].body);
  assert.equal(data.from, "IdoTours <tickets@gobusly.com>");
  assert.deepEqual(data.bcc, mail.bcc);
  assert.deepEqual(data.to, [mail.to]);
  assert.equal(Buffer.from(data.attachments[0].content, "base64").toString(), "%PDF-");
  await assert.rejects(transport.sendMail(mail), /422/);
  assert.equal(calls.length, 3);
});
