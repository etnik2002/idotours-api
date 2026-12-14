const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { verifyHalkbankCallbackHash } = require("../functions/halkbank-hash");

const digest = value => crypto.createHash("sha512").update(value).digest("base64");
const response = {
    Response: "Approved", oid: "HB123", amount: "615.00", AuthCode: "A|B",
    ErrMsg: "", encoding: "UTF-8", countdown: "5", hashAlgorithm: "ver3",
    HASH: digest("615.00|A\\|B||ver3|HB123|Approved|test"),
};

test("v3 approval without legacy HASHPARAMS", () => {
    assert.ok(verifyHalkbankCallbackHash(response, "test"));
});

test("reject changed order, status, amount, malformed fields and invalid signatures", () => {
    for (const patch of [{ oid: "HB124" }, { Response: "Declined" }, { amount: "1" },
        { HASH: "" }, { HASH: "bad" }, { oid: ["HB123"] }, { OID: "HB124" }]) {
        assert.equal(verifyHalkbankCallbackHash({ ...response, ...patch }, "test"), false);
    }
});

// Exercise the real callback with in-memory storage and a stub booking controller.
test("a signed callback creates one booking and a repeated callback returns its ID", async () => {
    const vm = require("node:vm");
    const fs = require("node:fs");
    const payment = {
        status: "pending", orderId: "HB123", bookingRequests: [{ body: {} }],
        async save() {},
    };
    let bookings = 0;
    const deps = {
        dotenv: { config() {} }, stripe: () => ({}),
        "../functions/halkbank-hash": require("../functions/halkbank-hash"),
        "../models/PendingPayment": {
            async findOne({ orderId }) { return orderId === payment.orderId ? payment : null; },
            async findOneAndUpdate(query, changes) {
                const allowed = query.status.$in || [query.status];
                return allowed.includes(payment.status) ? Object.assign(payment, changes) : null;
            },
        },
        "./booking-controller": {
            create(req, res) {
                bookings++;
                res.status(200).json({ data: { _id: "ticket123" } });
            },
        },
    };
    const sandbox = {
        module: {}, require: name => deps[name] || {}, console,
        process: { env: { HALKBANK_STORE_KEY: "test" } },
    };
    vm.runInNewContext(fs.readFileSync(require.resolve("../controllers/payment-controller"), "utf8"), sandbox);
    const callback = sandbox.module.exports.halkbankCallback;
    const res = { send: html => html };
    for (let i = 0; i < 2; i++) {
        const html = await callback({ body: response }, res);
        assert.match(html, /checkout\/success\?paymentId=HB123&bookingId=ticket123/);
    }
    assert.equal(payment.status, "approved");
    assert.equal(bookings, 1);
});

test("signed checkout returns to the active API even with stale service settings", async () => {
    const old = "https://idotours-api.onrender.com/";
    const active = "https://idotours-api-cb7k.onrender.com";
    const deps = {
        crypto, dotenv: { config() {} }, stripe: () => ({}),
        "../functions/halkbank-hash": require("../functions/halkbank-hash"),
        "../functions/responses": require("../functions/responses"),
        "../models/PendingPayment": { async create() {} },
    };
    const env = {
        HALKBANK_STORE_KEY: "test", HALKBANK_CLIENT_ID: "demo",
        HALKBANK_GATEWAY_URL: "https://bank.example",
        HALKBANK_CALLBACK_BASE_URL: old, API_URL: old, BACKEND_URL: old,
    };
    const sandbox = { URL, module: {}, require: name => deps[name] || {}, process: { env } };
    require("node:vm").runInNewContext(
        require("node:fs").readFileSync(require.resolve("../controllers/payment-controller"), "utf8"), sandbox,
    );
    const initiate = sandbox.module.exports.initiateHalkbankPayment;
    const req = { body: { amount: 10, bookingRequests: [{ body: { total_price: 10 } }] } };
    const res = { status() { return this; }, json(payload) { return payload; } };
    for (const config of [{}, { HALKBANK_CALLBACK_BASE_URL: "", RENDER_EXTERNAL_URL: active }]) {
        Object.assign(env, config);
        const { data: { fields } } = await initiate(req, res);
        assert.equal(fields.okUrl, active + "/payment/halkbank/callback");
        assert.equal(fields.failUrl, fields.okUrl);
        assert.equal(fields.refreshtime, "1");
        assert.ok(verifyHalkbankCallbackHash(fields, "test"));
    }
});
