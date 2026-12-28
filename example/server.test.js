// A real Express server on this computer, a real Stripe signature, and stand-ins for Stripe's answers and the database.
const test = require("node:test");
const assert = require("node:assert/strict");
const Stripe = require("stripe");
const { createServer } = require("./server.js");
const keys = { secret: "sk_test_x", publishable: "pk_test_x", webhookSecret: "whsec_example", live: false };

test("a buyer pays, Stripe's message arrives over HTTP, and the credits are added once", async () => {
  const stripe = new Stripe("sk_test_not_a_real_key"), balance = { ana: 0 }, saved = new Map(), asked = [];
  const session = { id: "cs_test_1", status: "complete", payment_status: "paid", currency: "usd", amount_total: 600, metadata: { userId: "ana", credits: "50", price: "600" }, payment_intent: null, line_items: { data: [{ quantity: 1, price: { unit_amount: 600 } }] } };
  stripe.checkout.sessions.retrieve = async () => session;
  stripe.checkout.sessions.create = async (order) => (asked.push(order), { url: "https://checkout.example/1", expires_at: Date.now() / 1000 + 3600 });
  stripe.refunds.list = stripe.disputes.list = () => ({ autoPagingToArray: async () => [] });
  session.payment_intent = { id: "pi_1", status: "succeeded" };
  const db = {
    collection: (c) => ({ doc: (id) => ({ c, id }) }),
    runTransaction: (work) => work({ get: async (d) => ({ data: () => saved.get(d.id) }), set: (d, v) => (d.c === "users" ? (balance[d.id] += v.credits) : saved.set(d.id, v)) }),
  };
  const requireAuth = (req, res, next) => (req.headers.who ? ((req.user = { id: req.headers.who }), next()) : res.sendStatus(401));
  const server = createServer({ stripe, db, increment: (n) => n, requireAuth, keys, siteUrl: "https://shop.example" }).listen(0, "127.0.0.1");
  await new Promise((up) => server.once("listening", up));
  const at = `http://127.0.0.1:${server.address().port}`;
  try {
    const buy = (who, body) => fetch(`${at}/checkout`, { method: "POST", headers: { "content-type": "application/json", ...(who && { who }) }, body: JSON.stringify(body) });
    assert.equal((await buy("", { packageId: 50, checkoutId: "one" })).status, 401);
    assert.equal((await buy("ana", { packageId: 50, checkoutId: "one", userId: "bob" })).status, 200);
    assert.equal(asked[0].metadata.userId, "ana");

    const body = JSON.stringify({ id: "evt_1", object: "event", type: "checkout.session.completed", data: { object: { id: "cs_test_1" } } });
    const send = (secret) => fetch(`${at}/stripe/webhook`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret }) }, body });
    assert.equal((await send("whsec_wrong")).status, 400);
    assert.equal(balance.ana, 0);
    assert.equal((await send(keys.webhookSecret)).status, 200);
    assert.equal((await send(keys.webhookSecret)).status, 200);
    const page = await fetch(`${at}/paid?session_id=cs_test_1`, { headers: { who: "ana" } });
    assert.equal(await page.text(), "Your credits are here.");
    assert.equal((await fetch(`${at}/paid?session_id=cs_test_1`, { headers: { who: "bob" } })).status, 404);
    assert.equal(balance.ana, 50);
  } finally {
    server.close();
  }
});
