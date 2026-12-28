// Real Stripe signatures, a stand-in for the database. Run: npm install && npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const Stripe = require("stripe");
const { checkKeys, startPayment, handleNotice } = require("./payments.js");
const stripe = new Stripe("sk_test_not_a_real_key");
const webhookSecret = "whsec_example";

// Like Firestore where it matters: set() replaces a record unless told to merge, and everything in a transaction is saved or nothing is.
function fakeDb({ failOnCommit } = {}) {
  const docs = new Map();
  let commits = 0;
  const save = (k, v, merge) => {
    const old = docs.get(k) ?? {}, next = merge ? { ...old } : {};
    for (const [f, x] of Object.entries(v)) next[f] = x?.add === undefined ? x : (old[f] ?? 0) + x.add;
    docs.set(k, next);
  };
  const doc = (path) => ({ path, set: async (v, o) => save(path, v, o?.merge) });
  return {
    docs,
    collection: (c) => ({ doc: (id) => doc(`${c}/${id}`) }),
    async runTransaction(work) {
      const writes = [];
      await work({ create: (d, v) => writes.push([d.path, v, true]), set: (d, v, o) => writes.push([d.path, v, false, o?.merge]) });
      if (++commits === failOnCommit) throw new Error("database down");
      if (writes.some(([k, , fresh]) => fresh && docs.has(k))) throw Object.assign(new Error("exists"), { code: 6 });
      for (const [k, v, , merge] of writes) save(k, v, merge);
    },
  };
}
const notice = (db, change = {}, signWith = webhookSecret, event = {}) => {
  const rawBody = JSON.stringify({ id: "evt_1", object: "event", livemode: false, type: "payment_intent.succeeded", ...event, data: { object: { id: "pi_1", amount_received: 600, currency: "usd", metadata: { userId: "ana", packageId: "50", credits: "50", price: "600" }, ...change } } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload: rawBody, secret: signWith });
  return { stripe, db, increment: (n) => ({ add: n }), rawBody, signature, webhookSecret, live: false };
};

test("seven copies of one notice add the credits once", async () => {
  const db = fakeDb();
  const all = await Promise.all(Array.from({ length: 7 }, () => handleNotice(notice(db))));
  assert(all.every((r) => r.status === 200));
  assert.equal(db.docs.get("users/ana").credits, 50);
});
test("a forged or altered notice is refused", async () => {
  const db = fakeDb();
  assert.equal((await handleNotice(notice(db, {}, "whsec_wrong"))).status, 400);
  const altered = notice(db);
  altered.rawBody = altered.rawBody.replace("ana", "bob");
  assert.equal((await handleNotice(altered)).status, 400);
  assert.equal(db.docs.size, 0);
});
test("no webhook secret means no credits", async () => {
  const db = fakeDb();
  assert.equal((await handleNotice({ ...notice(db), webhookSecret: "" })).status, 500);
  assert.equal(db.docs.size, 0);
});
test("the wrong amount or currency adds nothing, and is left for a person to find", async () => {
  for (const wrong of [{ amount_received: 1 }, { currency: "jpy" }, { metadata: { userId: "ana", packageId: "toString" } }]) {
    const db = fakeDb();
    await handleNotice(notice(db, wrong));
    assert.deepEqual([...db.docs.keys()], ["paymentsToReview/pi_1"]);
  }
});
test("a payment that failed, or that has no buyer, adds nothing", async () => {
  const db = fakeDb();
  await handleNotice(notice(db, {}, webhookSecret, { type: "payment_intent.payment_failed" }));
  await handleNotice(notice(db, { metadata: {} }));
  assert.equal(db.docs.size, 0);
});
test("a payment started before the deal was written down uses today's list", async () => {
  const db = fakeDb();
  await handleNotice(notice(db, { metadata: { userId: "ana", packageId: "50" } }));
  assert.equal(db.docs.get("users/ana").credits, 50);
});
test("adding credits keeps the old balance and the rest of the buyer's record", async () => {
  const db = fakeDb();
  db.docs.set("users/ana", { credits: 5, name: "Ana" });
  await handleNotice(notice(db));
  assert.deepEqual(db.docs.get("users/ana"), { credits: 55, name: "Ana" });
});
test("a price that changed after the buyer paid still pays out what they bought", async () => {
  const db = fakeDb();
  await handleNotice(notice(db, { amount_received: 400, metadata: { userId: "ana", packageId: "gone", credits: "30", price: "400" } }));
  assert.equal(db.docs.get("users/ana").credits, 30);
});
test("a test message adds nothing on a live server, and a live one adds nothing on a test server", async () => {
  const db = fakeDb();
  await handleNotice({ ...notice(db), live: true });
  await handleNotice(notice(db, {}, webhookSecret, { livemode: true }));
  assert.equal(db.docs.size, 0);
});
test("if the database fails at any point, Stripe is told, and the buyer is still paid exactly once", async () => {
  for (const failOnCommit of [1, 2]) {
    const db = fakeDb({ failOnCommit });
    // Stripe sends it again only until it hears OK. So by then the credits have to be there.
    for (let ok = false, tries = 0; !ok && tries < 3; tries++) ok = await handleNotice(notice(db)).then((r) => r.status === 200, () => false);
    assert.equal(db.docs.get("users/ana")?.credits, 50);
    await handleNotice(notice(db)).catch(() => {});
    await handleNotice(notice(db));
    assert.equal(db.docs.get("users/ana").credits, 50);
  }
});
test("the server decides the price, and the deal travels with the payment", async () => {
  const sent = [];
  const fake = { paymentIntents: { create: async (...a) => (sent.push(a), { client_secret: "s" }) } };
  const ask = { stripe: fake, userId: "ana", packageId: 50, checkoutId: "one" };
  await startPayment(ask);
  assert.equal(sent[0][0].amount, 600);
  assert.equal(sent[0][0].currency, "usd");
  assert.deepEqual(sent[0][0].metadata, { userId: "ana", packageId: "50", credits: "50", price: "600" });
  await startPayment({ ...ask, userId: "bob" });
  assert.notEqual(sent[0][1].idempotencyKey, sent[1][1].idempotencyKey);
  for (const missing of ["userId", "packageId", "checkoutId"]) assert.equal((await startPayment({ ...ask, [missing]: undefined })).status, 400);
  assert.equal((await startPayment({ ...ask, packageId: "toString" })).status, 400);
  assert.equal(sent.length, 2);
});
test("a double-click makes one payment, a new checkout makes another", async () => {
  const made = new Map();
  const fake = { paymentIntents: { create: async (_, { idempotencyKey: k }) => made.get(k) ?? made.set(k, { client_secret: `s${made.size}` }).get(k) } };
  const buy = (checkoutId) => startPayment({ stripe: fake, userId: "ana", packageId: 50, checkoutId });
  const [a, b] = await Promise.all([buy("one"), buy("one")]);
  assert.equal(a.clientSecret, b.clientSecret);
  assert.equal(made.size, 1);
  await buy("two");
  assert.equal(made.size, 2);
});
test("mixed test and live keys stop the server", () => {
  const live = { secret: "sk_live_x", publishable: "pk_live_x", webhookSecret, live: true };
  checkKeys(live);
  assert.throws(() => checkKeys({ ...live, publishable: "pk_test_x" }));
  assert.throws(() => checkKeys({ ...live, webhookSecret: "" }));
  assert.throws(() => checkKeys({ ...live, webhookSecret: "pk_live_x" }));
  checkKeys({ ...live, secret: "rk_live_x" });
  assert.throws(() => checkKeys({ ...live, secret: "rk_test_x" }));
});
