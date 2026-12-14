const crypto = require("node:crypto");

function escapeHashValue(value) {
    return String(value ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

// NestPay v3 signs the returned form fields, including empty values.
function createHalkbankHash(params, storeKey) {
    const values = Object.keys(params)
        .filter(key => !/^(hash|encoding|countdown)$/i.test(key))
        .sort((a, b) => {
            const x = a.toLowerCase();
            const y = b.toLowerCase();
            return x < y ? -1 : x > y ? 1 : 0;
        })
        .map(key => escapeHashValue(params[key]));
    values.push(escapeHashValue(storeKey));
    return crypto.createHash("sha512").update(values.join("|"), "utf8").digest("base64");
}

function verifyHalkbankCallbackHash(body, storeKey) {
    const hash = body.HASH || body.hash;
    const keys = Object.keys(body);
    if (!hash || !storeKey || keys.some(key => typeof body[key] !== "string") ||
        new Set(keys.map(key => key.toLowerCase())).size !== keys.length) return false;

    const expected = Buffer.from(createHalkbankHash(body, storeKey));
    const received = Buffer.from(hash);
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

module.exports = { createHalkbankHash, verifyHalkbankCallbackHash };
