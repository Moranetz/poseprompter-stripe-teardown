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
