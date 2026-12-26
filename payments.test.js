// Real Stripe signatures, a stand-in for the database. Run: npm install && npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const Stripe = require("stripe");
const { checkKeys, startPayment, handleNotice } = require("./payments.js");
const stripe = new Stripe("sk_test_not_a_real_key");
const webhookSecret = "whsec_example";

function fakeDb({ failOnce } = {}) {
  const docs = new Map();
  return {
    docs,
    collection: (c) => ({ doc: (id) => `${c}/${id}` }),
    async runTransaction(work) {
      const writes = [];
      await work({ create: (k, v) => writes.push([k, v, true]), set: (k, v) => writes.push([k, v]) });
      if (failOnce) { failOnce = false; throw new Error("database down"); }
      if (writes.some(([k, , fresh]) => fresh && docs.has(k))) throw Object.assign(new Error("exists"), { code: 6 });
      for (const [k, v] of writes) docs.set(k, k.startsWith("users/") ? { credits: (docs.get(k)?.credits ?? 0) + v.credits } : v);
    },
  };
}
const notice = (db, change = {}, signWith = webhookSecret) => {
  const rawBody = JSON.stringify({ id: "evt_1", object: "event", type: "payment_intent.succeeded", data: { object: { id: "pi_1", amount_received: 600, metadata: { userId: "ana", packageId: "50" }, ...change } } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload: rawBody, secret: signWith });
  return { stripe, db, increment: (n) => n, rawBody, signature, webhookSecret };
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
test("the wrong amount adds nothing", async () => {
  const db = fakeDb();
  await handleNotice(notice(db, { amount_received: 1 }));
  assert.equal(db.docs.size, 0);
});
test("if the database fails, the next copy still pays out", async () => {
  const db = fakeDb({ failOnce: true });
  await assert.rejects(handleNotice(notice(db)));
  await handleNotice(notice(db));
  assert.equal(db.docs.get("users/ana").credits, 50);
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
});
