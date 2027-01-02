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
  assert.deepEqual(rules("const idempotencyKey = `${user}-${Date.now()}`;\nstripe.paymentIntents.create(order, { idempotencyKey });"), [3]);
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
  const hook = (body) => `const e = stripe.webhooks.constructEvent(req.body, sig, secret);\nif (e.type === "payment_intent.succeeded") {\n${body}\n}`;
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
test("a file that can't be opened is reported, and the rest is still read", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  const fs = require("node:fs"), dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "closed-"));
  fs.writeFileSync(dir + "/a.js", "const stripe = 1;");
  fs.writeFileSync(dir + "/b.js", "const stripe = 1;", { mode: 0 });
  fs.mkdirSync(dir + "/c", { mode: 0 });
  const run = require("node:child_process").spawnSync(process.execPath, [__dirname + "/check.js", dir], { encoding: "utf8" });
  fs.chmodSync(dir + "/c", 0o700);
  fs.rmSync(dir, { recursive: true });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /couldn't open (?=.*b\.js)(?=.*\bc\b)/);
  assert.match(run.stdout, /1 file read/);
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

// 67 unsafe files and 53 safe ones. The script still misses three: the balance shown early, mixed keys, and a second licence for one payment.
const fs = require("node:fs"), path = require("node:path");
const samples = (kind) => fs.readdirSync(path.join(__dirname, "fixtures", kind)).map((dir) => {
  const root = path.join(__dirname, "fixtures", kind, dir), files = fs.readdirSync(root, { recursive: true }).filter((f) => /\.[cm]?[jt]sx?$/.test(f));
  return [dir, files.flatMap((f) => checkFile(f, fs.readFileSync(path.join(root, f), "utf8"), (spec) => {
    const at = path.join(root, path.dirname(f), spec); // a sample can have a second file, as real projects do
    return fs.existsSync(at) && fs.statSync(at).isFile() ? fs.readFileSync(at, "utf8") : "";
  }).map((x) => x.rule))];
});
test("the unsafe samples are caught, except three it can't see", () => {
  const want = require("./fixtures/expected.json");
  assert.deepEqual(samples("unsafe").filter(([dir, got]) => !got.includes(want[dir])).map(([dir]) => dir).sort(), ["34-balance-shown-early", "35-test-and-live-keys", "db-u12-prisma-license-create"]);
});
test("the safe samples raise nothing", () => {
  assert.deepEqual(samples("safe").filter(([, got]) => got.length), []);
});
test("its own code raises nothing", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
  for (const f of ["payments.js", "checkout.js"]) assert.deepEqual(checkFile(f, read(f)), []);
  assert.deepEqual(checkFile("example/server.js", read("example/server.js"), () => read("checkout.js")), []);
  assert.equal(checkFile("example/server.js", read("example/server.js"), () => "module.exports = {}").length, 1); // Next door doesn't check either.
});
test("correct server-side prices are left alone", () => {
  const pay = "await stripe.paymentIntents.create({ amount, currency: 'usd' });";
  for (const from of ["PRICES[req.body.packageId].cents", "calculateOrderAmount(req.body.items)", 'PACKS[formData.get("pack")].cents']) assert.deepEqual(rules(`const amount = ${from};\n${pay}`), []);
  assert.deepEqual(rules(`const amount = req.body.amount;\n${pay}`), [5]);
});
test("a live key in a file is caught, and never printed", () => {
  const key = ["sk", "live", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("_"), found = checkFile("pay.js", `new Stripe("${key}")`);
  assert.equal(found[0].rule, 4);
  assert(!JSON.stringify(found).includes(key));
  assert.deepEqual(rules("new Stripe(process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY)"), [4]);
  assert.deepEqual(rules("loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)"), []);
});
test("a checkout that finished isn't always paid", () => {
  const hook = (when) => `const e = stripe.webhooks.constructEvent(req.body, sig, secret);\nif (e.type === "checkout.session.completed"${when}) await order.update({ status: "paid" });`;
  assert.deepEqual(rules(hook("")), [3]);
  assert.deepEqual(rules(hook(' && s.payment_status !== "unpaid"')), []);
});
