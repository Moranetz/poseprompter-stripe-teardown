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
test("adding credits without recording the payment is caught", () => {
  const hook = (body) => `const e = stripe.webhooks.constructEvent(req.body, sig, secret);\nif (e.type === "checkout.session.completed") {\n${body}\n}`;
  assert.deepEqual(rules(hook("await user.update({ credits: { increment: 50 } });")), [3]);
  assert.deepEqual(rules(hook("user.credits = user.credits + 50;")), [3]);
  assert.deepEqual(rules(hook("await prisma.$transaction([payment.create({ id }), user.update({ credits: { increment: 50 } })]);")), []);
  assert.deepEqual(rules(hook("await sendReceipt(e);")), []);
});
test("a thank-you page that hands over the purchase is caught", () => {
  const page = (body) => `const s = await stripe.checkout.sessions.retrieve(id);\n${body}`;
  assert.deepEqual(rules(page("await db.user.update({ plan: 'pro' });"), "app/success/page.tsx"), [3]);
  assert.deepEqual(rules(page("return show(s.customer_email);"), "app/success/page.tsx"), []);
});
test("a project with nothing to read doesn't pass", () => {
  const dir = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "empty-"));
  const run = require("node:child_process").spawnSync(process.execPath, [__dirname + "/check.js", dir], { encoding: "utf8" });
  require("node:fs").rmdirSync(dir);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /haven't checked/);
});

function runOn(files) {
  const fs = require("node:fs"), path = require("node:path");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "pay-"));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  const run = require("node:child_process").spawnSync(process.execPath, [__dirname + "/check.js", dir], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true });
  return run;
}
test("payment code in another language is named, not passed over", () => {
  const run = runOn({ "page.js": "loadStripe(key);", "app.py": "import stripe" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /Stripe also appears in app\.py/);
});
test("a project without Stripe doesn't pass", () => {
  const run = runOn({ "index.js": "console.log(1);" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /none of them mention Stripe/);
});
test("a folder that isn't there gets a plain answer", () => {
  const run = require("node:child_process").spawnSync(process.execPath, [__dirname + "/check.js", "/no/such/folder"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /no folder at/);
});
test("a Stripe route that trusts what it's sent is caught, whatever the message is called", () => {
  const top = `const stripe = require("stripe")(key);\n`;
  const unsafe = [
    [`${top}app.post("/webhook", express.json(), (req, res) => { plan(req.body.data.object); });`],
    [`${top}app.post("/hooks/stripe", (req, res) => { if (req.body.type === "charge.succeeded") plan(); });`],
    [`${top}exports.stripeWebhook = onRequest(async (req, res) => { plan(req.body.data.object); });`],
    [`${top}webhooks.post("/", (req, res) => { plan(req.body); });`],
    [`${top}hono.post("/webhook", async (c) => { plan(await c.req.json()); });`],
    [`import Stripe from "stripe";\nexport async function POST(req) { plan(await req.json()); }`, "app/api/stripe/webhook/route.ts"],
  ];
  for (const [code, name] of unsafe) assert.deepEqual(rules(code, name), [1], code);
});
test("verified routes and other companies' messages are left alone", () => {
  const top = `const stripe = require("stripe")(key);\n`;
  assert.deepEqual(rules(`${top}app.post("/webhook", verifyStripeSignature, (req, res) => { plan(req.body); });`), []);
  assert.deepEqual(rules(`${top}app.post("/webhook", async (req, res) => { plan(await stripe.events.retrieve(req.body.id)); });`), []);
  assert.deepEqual(rules(`${top}app.post("/webhook/github", (req, res) => { build(req.body.ref); });`), []);
  assert.deepEqual(rules(`app.post("/webhooks/wave", (req, res) => { if (req.body.type === "invoice.paid") plan(); });`), []);
});
test("a price read off the request and passed on by name is caught", () => {
  assert.deepEqual(rules(`const { amount } = req.body;\nstripe.paymentIntents.create({ amount, currency: "usd" });`), [5]);
  assert.deepEqual(rules(`const { amount, userId } = await req.json();\nstripe.paymentIntents.create({\n  amount,\n  currency: "usd",\n});`), [5]);
  assert.deepEqual(rules(`const { price } = req.body;\nstripe.prices.create({ unit_amount: Math.round(price * 100) });`), [5]);
});
test("a price looked up on the server passes", () => {
  assert.deepEqual(rules(`const { packageId } = req.body;\nconst amount = PACKAGES[packageId].cents;\nstripe.paymentIntents.create({ amount, currency: "usd" });`), []);
});
test("a price checked against the server's own passes", () => {
  assert.deepEqual(rules(`const { amount, pack } = req.body;\nif (amount !== PACKS[pack].price) return res.status(400).end();\nstripe.paymentIntents.create({ amount, currency: "usd" });`), []);
});
test("credits added with $inc or += are caught when nothing records the payment", () => {
  const paid = `const e = stripe.webhooks.constructEvent(req.body, sig, secret);\nif (e.type === "payment_intent.succeeded") {\n`;
  assert.deepEqual(rules(`${paid}await User.updateOne({ _id }, { $inc: { credits: 50 } });\n}`), [3]);
  assert.deepEqual(rules(`${paid}user.credits += 50;\nawait user.save();\n}`), [3]);
});
