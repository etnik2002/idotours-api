const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const { sendBookingConfirmationEmailWithAttachment } = require("../helpers/email");

async function main() {
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const options = {
    from: "tickets@example.test",
    storeFiles: false,
    transport,
  };
  const booking = {
    _id: "507f1f77bcf86cd799439011",
    departure_date: "2027-01-16T08:00:00Z",
    destinations: {
      departure_station_label: "Tetovo",
      arrival_station_label: "Berlin",
    },
    price: 40,
    passengers: [
      { full_name: "Test Passenger One", email: "one@example.test", price: 20 },
      { full_name: "Test Passenger Two", email: "two@example.test", price: 20 },
    ],
  };

  let capturedMessage;
  const result = await sendBookingConfirmationEmailWithAttachment(booking, "en", {
    ...options,
    transport: {
      async sendMail(message) {
        assert.deepEqual(message.bcc, ["two@example.test"]);
        assert.equal(message.attachments.length, booking.passengers.length);
        for (const attachment of message.attachments) {
          assert.equal(attachment.content.subarray(0, 5).toString(), "%PDF-");
        }
        const sent = await transport.sendMail(message);
        capturedMessage = sent.message.toString();
        return sent;
      },
    },
  });

  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.attachmentCount, 2);
  assert.equal((capturedMessage.match(/Content-Type: application\/pdf/g) || []).length, 2);
  console.log("Ticket email check passed. Generated a local MIME message with two PDF attachments.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
