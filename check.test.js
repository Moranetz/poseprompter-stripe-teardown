const test = require("node:test");
const assert = require("node:assert/strict");
const { checkFile } = require("./check.js");
const rules = (code, name = "server.js") => checkFile(name, code).map((f) => f.rule);

test("a paid message nobody verified is caught", () => {
  assert.deepEqual(rules(`app.post("/api/webhook", (req, res) => { if (req.body.type === "payment_intent.succeeded") pay(); });`), [1]);
});
test("a verified one passes", () => {
  assert.deepEqual(rules(`app.post("/hook", raw, (req, res) => { const e = stripe.webhooks.constructEvent(req.body, sig, secret); if (e.type === "checkout.session.completed") pay(); });`), []);
});
test("falling back to an unsigned message is caught", () => {
  assert.deepEqual(rules(`if (secret) {\n e = stripe.webhooks.constructEvent(req.body, sig, secret);\n} else {\n e = JSON.parse(req.body);\n}`), [1]);
});
test("reading JSON before the Stripe route is caught, after it is fine", () => {
  const json = `app.use(express.json());`, hook = `app.post("/webhook", express.raw({ type: "application/json" }), go);`;
  assert.deepEqual(rules(`${json}\n${hook}`), [1]);
  assert.deepEqual(rules(`${hook}\n${json}`), []);
});
test("a repeat-protection key made from the time is caught", () => {
  assert.deepEqual(rules("const idempotencyKey = `${user}-${Date.now()}`;"), [3]);
  assert.deepEqual(rules("const idempotencyKey = `${user}-${checkoutId}`;"), []);
});
test("a price from the browser is caught", () => {
  assert.deepEqual(rules(`create({ unit_amount: req.body.amount })`), [5]);
});
test("money routes need a sign-in check", () => {
  assert.deepEqual(rules(`app.post("/api/checkout", async (req, res) => { start(); });`), [5]);
  assert.deepEqual(rules(`app.post("/api/checkout", authenticateUser, async (req, res) => { start(); });`), []);
  assert.deepEqual(rules(`app.post("/api/refund", authenticateUser, async (req, res) => { give(); });`), [5]);
  assert.deepEqual(rules(`export async function POST(req) { return pay(); }`, "app/api/checkout/route.ts"), [5]);
  assert.deepEqual(rules(`export async function POST(req) { const s = await getServerSession(); return pay(s); }`, "app/api/checkout/route.ts"), []);
});
test("comments are ignored", () => {
  assert.deepEqual(rules(`// create({ unit_amount: req.body.amount })\n/* idempotencyKey = Date.now() */`), []);
});
