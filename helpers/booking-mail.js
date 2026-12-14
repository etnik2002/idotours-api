const { randomUUID } = require("node:crypto");

function bookingMailTransport(smtp) {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return smtp;

  return {
    async sendMail({ to, bcc, subject, html, attachments = [] }) {
      const payload = {
        from: process.env.RESEND_FROM || "IdoTours <tickets@gobusly.com>",
        to: Array.isArray(to) ? to : [to],
        ...(bcc?.length ? { bcc } : {}),
        subject,
        html,
        attachments: attachments.map(({ filename, content, contentType }) => ({
          filename,
          content: Buffer.from(content).toString("base64"),
          content_type: contentType,
        })),
      };
      // Reuse the same key on a transient retry, but allow intentional resends.
      const idempotencyKey = randomUUID();
      for (let attempt = 0; attempt < 2; attempt++) {
        let response;
        try {
          response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
              "Idempotency-Key": idempotencyKey,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(12000),
          });
        } catch {
          if (attempt === 0) continue;
          throw new Error("Resend connection failed");
        }
        const result = await response.json().catch(() => ({}));
        if (response.ok && result?.id) return { messageId: result.id };
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise(resolve => setTimeout(resolve, 1100));
          continue;
        }
        throw new Error(`Resend request failed (${response.status}, ${result?.name || "invalid_response"})`);
      }
    },
  };
}

module.exports = { bookingMailTransport };
