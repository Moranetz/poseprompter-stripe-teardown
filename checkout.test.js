// The real Stripe library, talking to a stand-in Stripe on this computer, and a stand-in database.
// Nothing leaves your machine. Run: npm install && npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const Stripe = require("stripe");
const { startCheckout, handleCheckoutNotice, handleReturn } = require("./checkout.js");
const payments = require("./payments.js");
const webhookSecret = "whsec_example";

const world = { answers: new Map() }; // What Stripe currently knows about one sale.
function sell(session = {}) {
  world.session = {
    id: "cs_test_1", object: "checkout.session", status: "complete", payment_status: "paid", currency: "usd",
    amount_subtotal: 600, amount_total: 600, metadata: { userId: "ana", credits: "50", price: "600" }, ...session,
  };
  world.item = { quantity: 1, price: { unit_amount: 600 } };
  world.intent = { id: "pi_1", status: "succeeded" };
  world.refunds = [];
  world.disputes = [];
}
const list = (data) => ({ object: "list", data, has_more: false });
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const expanded = url.searchParams.toString().includes("expand");
  const ours = url.searchParams.get("payment_intent") === "pi_1";
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    const send = (json, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
    if (world.down) return send({ error: { message: "Stripe is down" } }, 400);
    if (req.method === "POST") {
      const key = req.headers["idempotency-key"];
      if (!world.answers.has(key)) world.answers.set(key, { id: `cs_test_${world.answers.size}`, url: `https://checkout.example/${world.answers.size}`, expires_at: world.expiresAt, sent: new URLSearchParams(body) });
      return send(world.answers.get(key));
    }
    const { session, item, intent } = world;
    const intentShown = session.payment_intent === null ? null : expanded ? intent : intent.id;
    if (url.pathname === "/v1/checkout/sessions") return send(list(ours ? [{ ...session, payment_intent: "pi_1" }] : []));
    if (url.pathname === `/v1/checkout/sessions/${session.id}`) return send({ ...session, payment_intent: intentShown, ...(expanded && { line_items: list([item]) }) });
    if (url.pathname === "/v1/refunds") return send(list(ours ? world.refunds : []));
    if (url.pathname === "/v1/disputes") return send(list(ours ? world.disputes : []));
    send({ error: { message: `No such page ${url.pathname}` } }, 404);
  });
});
let stripe;
test.before(async () => {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  stripe = new Stripe("sk_test_not_a_real_key", { host: "127.0.0.1", port: server.address().port, protocol: "http", maxNetworkRetries: 0, telemetry: false });
});
test.after(() => { server.closeAllConnections(); server.close(); });

// Like Firestore: if something you read was changed before you finish, your work is thrown away and run again.
function fakeDb({ failOnce } = {}) {
  const docs = new Map();
  const versions = new Map();
  return {
    docs,
    collection: (c) => ({ doc: (id) => `${c}/${id}` }),
    async runTransaction(work) {
      for (;;) {
        const seen = new Map();
        const writes = [];
        await work({
          get: async (k) => { seen.set(k, versions.get(k)); return { data: () => docs.get(k) }; },
          set: (k, v) => writes.push([k, v]),
        });
        if (failOnce) { failOnce = false; throw new Error("database down"); }
        if ([...seen].some(([k, v]) => versions.get(k) !== v)) continue;
        for (const [k, v] of writes) {
          docs.set(k, k.startsWith("users/") ? { credits: (docs.get(k)?.credits ?? 0) + v.credits } : v);
          versions.set(k, (versions.get(k) ?? 0) + 1);
        }
        return;
      }
    },
  };
}
const signed = (body, secret = webhookSecret) => {
  const rawBody = JSON.stringify(body);
  return { stripe, increment: (n) => n, rawBody, webhookSecret, signature: stripe.webhooks.generateTestHeaderString({ payload: rawBody, secret }) };
};
const about = { checkout: { id: "cs_test_1" }, charge: { id: "re_or_dp_1", payment_intent: "pi_1" }, refund: { id: "re_1", payment_intent: "pi_1" } };
const notice = (type, secret) => signed({ id: "evt_1", object: "event", type, data: { object: about[type.split(".")[0]] } }, secret);
const tell = (db, type) => handleCheckoutNotice({ ...notice(type), db });
const completed = "checkout.session.completed";
const balance = (db) => db.docs.get("users/ana")?.credits ?? 0;
const back = (amount, status = "succeeded") => ({ amount, status, currency: "usd" });
const dispute = (amount, ...moved) => ({ amount, currency: "usd", balance_transactions: moved.map((m) => ({ amount: m })) });

test("seven copies of one message, and the buyer landing on the page, add the credits once", async () => {
  sell();
  const db = fakeDb();
  const land = () => handleReturn({ stripe, db, increment: (n) => n, userId: "ana", sessionId: "cs_test_1" });
  const all = await Promise.all([...Array.from({ length: 7 }, () => tell(db, completed)), land(), land()]);
  assert(all.every((r) => r.status === 200));
  assert.equal(balance(db), 50);
});
test("a forged, altered, unsigned or thin message is refused", async () => {
  sell();
  const db = fakeDb();
  const altered = notice(completed);
  altered.rawBody = altered.rawBody.replace("cs_test_1", "cs_test_2");
  const thin = signed({ id: "evt_1", object: "v2.core.event", type: "v1.checkout.session.completed", related_object: { id: "cs_test_1" } });
  for (const bad of [notice(completed, "whsec_wrong"), altered, { ...notice(completed), signature: undefined }, thin])
    assert.equal((await handleCheckoutNotice({ ...bad, db })).status, 400);
  assert.equal((await handleCheckoutNotice({ ...notice(completed), db, webhookSecret: "" })).status, 500);
  assert.equal(db.docs.size, 0);
});
test("tax and discounts still add the credits", async () => {
  for (const change of [{ amount_total: 653 }, { amount_total: 480 }, { amount_total: 0, payment_status: "no_payment_required", payment_intent: null }]) {
    sell(change);
    const db = fakeDb();
    await tell(db, completed);
    assert.equal(balance(db), 50);
  }
});
test("the wrong price, quantity, currency or a sale that isn't ours adds nothing", async () => {
  for (const wrong of [() => (world.item.price.unit_amount = 1), () => (world.item.quantity = 2), () => (world.session.currency = "jpy"), () => (world.session.metadata = {})]) {
    sell();
    wrong();
    const db = fakeDb();
    assert.equal((await tell(db, completed)).status, 200);
    assert.equal(balance(db), 0);
  }
});
test("a bank payment adds credits when the money arrives, and none if it never does", async () => {
  sell({ payment_status: "unpaid" });
  world.intent.status = "processing";
  const db = fakeDb();
  await tell(db, completed);
  assert.equal(balance(db), 0);
  assert.equal(db.docs.get("checkouts/cs_test_1").state, "waiting");
  world.intent.status = "requires_payment_method";
  await tell(db, "checkout.session.async_payment_failed");
  assert.equal(balance(db), 0);
  assert.equal(db.docs.get("checkouts/cs_test_1").state, "failed");
  sell();
  await tell(db, "checkout.session.async_payment_succeeded");
  await tell(db, completed); // The first message, sent again late.
  assert.equal(balance(db), 50);
});
test("refunds take back their share once, and a failed refund gives it back", async () => {
  sell({ amount_total: 650 }); // With tax, so half the money is 325.
  const db = fakeDb();
  await tell(db, completed);
  world.refunds = [back(325, "pending")];
  await Promise.all([tell(db, "refund.created"), tell(db, "refund.updated"), tell(db, "charge.refunded")]);
  assert.equal(balance(db), 25);
  world.refunds = [back(325), back(325)];
  await tell(db, "refund.created");
  assert.equal(balance(db), 0);
  world.refunds = [back(325), back(325, "failed")];
  await tell(db, "refund.failed");
  await tell(db, "refund.created"); // Out of order.
  assert.equal(balance(db), 25);
});
test("a refund message that arrives before the payment message still ends at zero", async () => {
  sell();
  world.refunds = [back(600)];
  const db = fakeDb();
  await tell(db, "refund.created");
  await tell(db, completed);
  assert.equal(balance(db), 0);
});
test("a dispute takes the credits back, winning returns them, and a question from the bank does neither", async () => {
  sell();
  const db = fakeDb();
  await tell(db, completed);
  world.disputes = [dispute(600)];
  await tell(db, "charge.dispute.created");
  assert.equal(balance(db), 50);
  world.disputes = [dispute(600, -600)];
  await tell(db, "charge.dispute.funds_withdrawn");
  assert.equal(balance(db), 0);
  world.refunds = [back(300)]; // Refund and dispute together never take more than was given.
  await tell(db, "refund.created");
  assert.equal(balance(db), 0);
  world.refunds = [];
  world.disputes = [dispute(600, -600, 600)];
  await tell(db, "charge.dispute.funds_reinstated");
  assert.equal(balance(db), 50);
});
test("credits already spent leave the balance below zero", async () => {
  sell();
  const db = fakeDb();
  await tell(db, completed);
  db.docs.set("users/ana", { credits: 10 });
  world.refunds = [back(600)];
  await tell(db, "refund.created");
  assert.equal(balance(db), -40);
});
test("an expired page adds nothing", async () => {
  sell({ status: "expired", payment_status: "unpaid", payment_intent: null });
  const db = fakeDb();
  await tell(db, "checkout.session.expired");
  assert.equal(balance(db), 0);
  assert.equal(db.docs.get("checkouts/cs_test_1").state, "expired");
});
test("if the database or Stripe fails, the next copy still pays out", async () => {
  sell();
  const db = fakeDb({ failOnce: true });
  await assert.rejects(tell(db, completed));
  world.down = true;
  await assert.rejects(tell(db, completed));
  world.down = false;
  await tell(db, completed);
  assert.equal(balance(db), 50);
});
test("nobody can claim or look at someone else's checkout", async () => {
  sell();
  const db = fakeDb();
  const land = (userId, sessionId = "cs_test_1") => handleReturn({ stripe, db, increment: (n) => n, userId, sessionId });
  assert.equal((await land("bob")).status, 404);
  assert.equal((await land("", "cs_test_1")).status, 400);
  assert.equal((await land("ana", "../refunds")).status, 400);
  assert.equal(db.docs.size, 0);
});
test("a double-click opens one page, a new checkout another, and an expired page is never handed out", async () => {
  world.expiresAt = Math.floor(Date.now() / 1000) + 86400;
  const buy = (checkoutId, packageId = "50") => startCheckout({ stripe, userId: "ana", packageId, checkoutId, siteUrl: "https://shop.example" });
  const [a, b] = await Promise.all([buy("one"), buy("one")]);
  assert.equal(a.url, b.url);
  assert.notEqual((await buy("two")).url, a.url);
  const sent = [...world.answers.values()][0].sent;
  assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "600");
  assert.equal(sent.get("metadata[userId]"), "ana");
  assert.equal((await buy("three", "constructor")).status, 400);
  world.expiresAt = Math.floor(Date.now() / 1000) - 1;
  assert.equal((await buy("old")).status, 410);
});
test("payments.js adds nothing for a Checkout sale, so running both can't pay twice", async () => {
  const db = fakeDb();
  const body = { id: "evt_2", object: "event", type: "payment_intent.succeeded", data: { object: { id: "pi_1", amount_received: 600, metadata: {} } } };
  assert.equal((await payments.handleNotice({ ...signed(body), db })).status, 200);
  assert.equal(db.docs.size, 0);
});
test("a won dispute returns every credit even if less money came back", async () => {
  sell(); const db = fakeDb(); await tell(db, completed);
  world.disputes = [{ ...dispute(600, -540), currency: "usd", status: "needs_response" }];
  await tell(db, "charge.dispute.funds_withdrawn"); assert.equal(balance(db), 0);
  world.disputes = [{ ...dispute(600, -540, 535), status: "won" }];
  await tell(db, "charge.dispute.closed"); assert.equal(balance(db), 50);
});
