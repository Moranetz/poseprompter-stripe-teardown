#!/usr/bin/env node
// Looks for payment mistakes in a JavaScript or TypeScript project. Reads files only, and never prints a key.
// Usage: node check.js path/to/your/project (or no path, for the folder you're in)
const { spawnSync } = require("node:child_process");
const fs = require("node:fs"), path = require("node:path");

const KEYS = [
  ["Stripe live key", /\b[sr]k_live_[A-Za-z0-9]{20,}/], ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9+/]{24,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36}/], ["Anthropic key", /\bsk-ant-[\w-]{20,}/],
  ["OpenAI key", /(?<![\w-])sk-(?!ant-)(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{32,}/], ["AWS key", /\bAKIA[0-9A-Z]{16}/],
];
const realKey = (k) => !!k && !/x{6,}|your[-_]|example|\.\.\.|not_a_real/i.test(k);
// Route objects: app, router, and any name this file gives to an Express, Hono or Fastify one.
const routeRx = (code) => {
  const names = [...code.matchAll(/\b(\w+)\s*=\s*(?:new\s+Hono\b|(?:express\.)?Router\(|express\(|[Ff]astify\()|\b(\w+)\s*:\s*(?:FastifyInstance|Hono|Express|Router)\b/g)].map((m) => m[1] ?? m[2]);
  return new RegExp(`\\b(?:${[...new Set(["app", "router", "fastify", ...names])].join("|")})\\d*\\.(?:(?:post|put|patch|delete)(?:<.*>)?\\(\\s*|route\\(\\s*(?=[^)]*\\)\\s*\\.(?:post|put|patch|delete)\\())['"\`]([^'"\`]+)['"\`]`);
};
const MONEY = /refund|credit|reward|payment|charge|checkout|billing|(?<!un)subscri|payout|balance|purchase|stripe/i;
const GIVES = /refund|reward|grant|bonus|add-?credit/i;
const SIGNED_IN = /\b(?:auth(?:User|Guard|Check|Required)|(?:user|check|ensure|verify|admin|jwt)Auth|isLoggedIn|loginRequired|protect(?:Route)?)\b|\bgetClaims\(|\bget(?:Api|Auth|Request|Server)Context\(|authenticat|requireAuth|requireUser|isAuth|with(?:Auth|Admin|User|Session)\b|requireAdmin|verify_?Token|authMiddleware|verifyIdToken|getUser\(|getServerSession|currentUser|\bauth\(\)|getSession\(|(?:read|get|require|current)\w*UserId\(\s*\)|getUserByCookie|validateUser|get\w*User\w*Middleware|\bprotect\b|require\w*(?:User|Session|SignIn|Login)\b|!==?\s*process\.env\.\w*(?:SECRET|KEY|TOKEN)/i;
const PAID = /['"`](?:v1\.)?(?:payment_intent\.succeeded|checkout\.session\.completed|invoice\.paid|invoice\.payment_succeeded|charge\.succeeded)['"`]/;
const VERIFIES = /constructEvent|parseEventNotification|events\.retrieve\(|verif\w*(?:stripe|webhook|signature)|(?:stripe|webhook|signature)\w*verif/i;
const READS_BODY = /\b(?:req|request)\b[\w\s!?)]*\.\s*(?:body|rawBody|json\b|text\()|JSON\.parse\(\s*event\.body/;
const ADDS_1 = /\bincrement\s*[:(]|\$inc\b[^}]*\b\w*(?:credit|balance|token)|\b\w*(?:credit|balance|token)s?\s*\+=|\+=\s*\w*(?:credit|amount|token)|\b\w*(?:credit|balance|token)s?\s*[:=][^=>\n]*[\w)}]\s*\+\s*[\w$?(]|\b(?:add|grant|give|increase)\w*(?:Credit|Token|Balance)s?\(|\brpc\(\s*['"`]\w*(?:add|grant|give|increase|increment)\w*(?:credit|token|balance)/i;
const ADDS_2 = /\bincrement\s*[:(]|\$inc\b[^}]*\b\w*(?:credit|balance|token)|\b\w*(?:credit|balance|token)s?\s*\+=|\+=\s*\w*(?:credit|amount|token)|\b\w*(?:credit|balance|token)s?\s*[:=][^=>\n]*\w\s*\+\s*\w|\badd\w*(?:Credit|Token|Balance)s?\(|\b\w*(?:credit|balance|token)s?\b["'`]?\s*[:=][^\n]*?\b\w*(?:credit|balance|token)s?\b["'`)}]*(?:\s*(?:\|\||\?\?)\s*0\s*\))?\s*\+\s*[$?:@(\w]|\.rpc\(\s*['"`](?:add|increment|grant|give|top_?up)_?\w*(?:credit|balance|token)/i;
const ADDS = { test: (l) => ADDS_1.test(l) || ADDS_2.test(l) };
const WRITES = /\.(?:update|updateOne|updateMany|set|insert|insertOne|upsert)\(|\bUPDATE\s+\w+\s+SET\b/;
const MAKES = /^(?!.*\b(?:stripe|sessions|customers)\b).*\.(?:create|createMany|findByIdAndUpdate|findOneAndUpdate)\(|\bINSERT\s+INTO\b/;
const ONCE = /\$ne\b|on\s*conflict|onConflict|already|processed|duplicate|fulfilled|P2002|23505|event\.id\b|unique/i;
// A transaction stops repeats only if it also looks at the payment: its Stripe ID, or an order still pending.
const SAVED_ID = /\blast_?(?:stripe|checkout|session|payment|event)\w*\s*[:=]|\b(?:is_?)?paid\s*:\s*false\b|\b(?:checkout_?|stripe_?|payment_?)(?:session|event|intent|payment)?_?id\s*:(?!\s*(?:string|number)\b)/i;
const PAYMENT_ID = /\b(?:event|session|intent|invoice|charge|object|paymentIntent|payment|paid|checkout\w*)[!?]?\.id\b|\bpayment_?intent_?id\b|\.payment_intent\b|\{\s*id\s*[,}]|pending|unpaid/i;
const recordsPayment = (code) => {
  const c = code.split("\n").filter((l) => !/\b(?:console|log|logger)\.\w+\(/.test(l)).join("\n")
    .replace(/\b(?:user|profile|account|customer|org\w*|team|member)s?\.findUnique\w*/gi, ""); // looking a user up records nothing
  if (/\b(?:already|duplicate)\b/i.test(code)) return true; // often only said in a log line: "already processed, skipping"
  return ONCE.test(c) || SAVED_ID.test(c) || ((/transaction/i.test(c) || c.split(/\.rpc\(/).slice(1).some((x) => PAYMENT_ID.test(x.slice(0, 300)))) && PAYMENT_ID.test(c));
};
// A name like skipSignatureVerification is the opposite of a check.
const checksSender = (code) => VERIFIES.test(code.replace(/\b(?:skip|disable|bypass|ignore|unverified)\w*/gi, ""));
const BODY = String.raw`\(?\s*(?:(?:await\s+)?\w+\.parse(?:Async)?\(\s*)?\(?(?:await\s+)?(?:(?:c|ctx)\.)?(?:req|request)\.(?:body\b|json(?:<[^\n]*?>)?\(\))|JSON\.parse\(\s*(?:event|req|request)\.body`;
// Makes a new value every time it runs. cart.uuid doesn't, and Math.floor(Date.now() / 60000) holds still for a minute.
const FRESH = /(?<!Math\.floor\(\s*)Date\.now\(|Math\.random\(|randomUUID\(|(?<!\.)\buuid(?:v\d)?\(|\bv4\(|nanoid\(/;
const PRICE = /^(?:(?:unit_?)?amount|price|total)(?:_?in)?_?(?:cents|usd|dollars)?$/i;
const uncomment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/.*$/gm, "$1");

// near(path) returns the code of a file this one imports, or nothing if it can't be found.
function checkFile(name, source, near = () => "") {
  // A script that signs its own practice messages is sending them, not receiving them.
  if (/generateTestHeaderString\(|\bt=[^'"`\n]*,v1=/.test(source) && !/constructEvent|express\(/.test(source)) return [];
  const code = uncomment(source), ROUTE = routeRx(code), lines = code.split("\n"), found = [];
  const add = (i, rule, text) => found.push({ file: name, line: i + 1, rule, text });
  const lineOf = (rx, from = 0) => lines.findIndex((l, i) => i >= from && rx.test(l));

  // Where Stripe's messages arrive: a route, a Firebase function, or a Next.js file with a webhook path.
  const stripes = (p) => /stripe/i.test(p) && /hook/i.test(p) || (/webhooks?\/?$/i.test(p) && /stripe/i.test(code));
  const file = name.replace(/(?:\/route)?\.[cm]?[jt]sx?$/, "").split("/").slice(-3).join("/");
  let hook = lines.findIndex((l) => {
    const p = l.match(/\.(?:post|all)\(\s*['"`]([^'"`]+)['"`]/)?.[1] ?? l.match(/(\w*webhook\w*)\s*=.*\bonRequest\b/i)?.[1];
    if (/\b\w*webhooks?\w*\.post\(/i.test(l) && /stripe/i.test(code)) return true;
    return p && (stripes(p) || (/webhook/i.test(p) && /onRequest/.test(l) && /stripe/i.test(code)));
  });
  const entry = lineOf(/\bexport\b.*\b(?:POST|handler)\b|\bexports\.(?:POST|handler)\b|\bexport default\b/);
  if (hook < 0 && entry >= 0 && stripes(file)) hook = entry;

  const paid = lineOf(PAID), verify = lineOf(/constructEvent(?:Async)?\(/);
  // The end of an Express route is the first line that closes back at its own indent.
  const block = (i) => { const pad = lines[i].match(/^\s*/)[0]; const n = lines.slice(i + 1).findIndex((l) => l.startsWith(pad + "}")); return lines.slice(i, n < 0 ? undefined : i + n + 2).join("\n"); };
  if (checksSender(code)) {
    hook = -1;
    // One checked route doesn't cover a second one beside it.
    if (!lines.some((l) => /\.use\(/.test(l) && VERIFIES.test(l))) lines.forEach((l, i) => {
      const p = l.match(/\.post\(\s*['"`]([^'"`]+)['"`]/)?.[1];
      if (p && stripes(p) && /stripe/i.test(block(i)) && !checksSender(block(i)) && /=\s*(?:req|request)\.body\b(?!\.)|\b(?:req|request)\.body\.(?:type|data)\b/.test(block(i))) add(i, 1, "Takes messages from Stripe without checking that Stripe sent them");
    });
  }
  // The message and its signature are passed on to a function from another file. That file has to do both jobs.
  const passes = !checksSender(code) && /stripe-signature/i.test(code) && /(?:from\s*|require\(\s*)['"`][.@~]/.test(code) && (hook >= 0 || paid >= 0);
  const imports = [...code.matchAll(/(?:from\s*|require\(\s*)['"`]([.@~][^'"`]*)['"`]/g)].map((m) => uncomment(near(m[1])));
  const checkedThere = passes && imports.some(checksSender);
  // app.post("/webhook", express.raw(...), handler): the reading and the checking both happen elsewhere.
  const call = hook >= 0 && /\.(?:post|all)\(/.test(lines[hook]) ? lines.slice(hook, hook + 1 + Math.max(0, lines.slice(hook, hook + 6).findIndex((l) => /\)\s*;?\s*$/.test(l)))).join("\n") : "";
  const handsOver = !passes && /\)\s*;?\s*$/.test(call) && !/\{\s*$/m.test(call) && !READS_BODY.test(call) && /(?:from\s*|require\(\s*)['"`][.@~]/.test(code);
  const handledSafely = handsOver && imports.some((c) => checksSender(c));
  if (handledSafely) hook = -1;
  if (passes && !checkedThere) add(Math.max(hook, 0) || lineOf(/stripe-signature/i), 1, "Passes Stripe's message to another file. Make sure that file checks the signature and records the payment");
  else if (!passes && hook >= 0 && READS_BODY.test(code)) add(hook, 1, handsOver ? "Passes Stripe's message to another file. Make sure that file checks the signature and records the payment" : "Takes messages from Stripe without checking that Stripe sent them");
  // Other billing companies send "invoice.paid" too, so that name alone needs Stripe in the file.
  else if (!passes && paid >= 0 && (/stripe/i.test(code) || !/invoice/.test(lines[paid])) && !checksSender(code) && (/\.[jt]sx$/.test(name) ? READS_BODY : /req(?:uest)?\b|JSON\.parse\(\s*event\.body/).test(code)) add(paid, 1, "Acts on a \"paid\" message without checking that Stripe sent it");
  if (verify >= 0) lines.slice(verify, verify + 20).forEach((l, i) => {
    if (/JSON\.parse\((?:req|request|raw|body|payload)/.test(l)) add(verify + i, 1, "Can accept a message with no signature. Make sure that can never happen on your live server");
  });
  // The same variable is filled from the signed message in one branch and the raw request in another.
  const signed = verify < 0 ? null : lines[verify].match(/\b(\w+)\s*=\s*(?:await\s+)?[\w.]*constructEvent/)?.[1];
  if (signed && !found.length) {
    const unsigned = new RegExp(`\\b${signed}\\s*(?::[^=]+)?=\\s*(?:${BODY}|JSON\\.parse\\()`);
    const at = lines.findIndex((l, i) => i >= verify - 25 && i <= verify + 25 && unsigned.test(l));
    if (at >= 0) add(at, 1, "Can accept a message with no signature. Make sure that can never happen on your live server");
  }
  // Bank payments finish the checkout first and can fail days later.
  const adds = lineOf(ADDS), done = lines.findIndex((l) => /['"`]checkout\.session\.completed['"`]/.test(l) && !/^\s*['"`][\w.]+['"`]\s*,?\s*$/.test(l));
  if (done >= 0 && (adds >= 0 || lineOf(/\b(?:plan|paid|premium|status|subscri\w*|fulfil\w*)\b.*(?:true|['"`](?:paid|pro|active|complete))/i) >= 0) && !/payment_status|payment_intent\.succeeded|mode\s*[!:=]=*\s*['"`]subscription|subscriptions\.retrieve/.test(code) && !imports.some((c) => /payment_status['"]?\]?\s*[!=]==?/.test(c))) add(done, 3, "Hands over the purchase when the checkout finishes, paid or not. Bank payments take days and can fail, so check payment_status first");
  if (!passes && (paid >= 0 || hook >= 0) && adds >= 0 && !recordsPayment(code)) add(adds, 3, "Adds credits, and nothing here seems to record the payment. If Stripe repeats the message, they may be added again");
  const looked = lineOf(/checkout\.sessions\.retrieve\(/), gives = looked < 0 ? -1 : lines.findIndex((l, i) => i >= looked && (WRITES.test(l) || ADDS.test(l) || (i < looked + 40 && MAKES.test(l))));
  if (gives >= 0 && verify < 0 && !recordsPayment(code)) add(gives, 3, "Hands over the purchase when the buyer comes back from paying. A refresh may give it twice, and a buyer who closes the tab may get nothing");
  // The same thing in an Express route that shares its file with the webhook, or that never asks Stripe at all.
  const back = "Hands over the purchase when the buyer comes back from paying. A refresh may give it twice, and a buyer who closes the tab may get nothing";
  lines.forEach((l, i) => {
    const m = l.match(/\.(get|post)\(\s*['"`]([^'"`]+)['"`]/);
    if (!m || /webhook/i.test(m[2])) return;
    const b = block(i), asks = /(?:sessions|paymentIntents)\.retrieve\(/.test(b), once = recordsPayment(b);
    if (asks && !once && !/constructEvent/.test(b) && (verify >= 0 || !/sessions\.retrieve\(/.test(b)) && b.split("\n").some((x) => ADDS.test(x))) add(i, 3, back);
    else if (!asks && m[1] === "get" && /success|thank|complete|confirm|return/i.test(m[2]) && /stripe/i.test(code) && (ADDS.test(b) || (/\bUPDATE\b|\.(?:update|updateOne|findByIdAndUpdate)\(/.test(b) && /status['"`]?\s*[:=]\s*['"`]paid|\bpaid['"`]?\s*[:=]\s*true/i.test(b)))) add(i, 3, "Marks something as paid because a page was opened, without asking Stripe. Anyone can open the page");
  });
  const landing = /(?:^|\/)(?:app|pages)\/.*(?:success|thank-?you)/i.test(name) && gives < 0 ? lineOf(/\.update(?:One)?\(.*(?:plan|paid|premium|\bpro\b|credit|subscri)/i) : -1;
  if (landing >= 0 && !/verif|retriev|payment_status/i.test(code) && !recordsPayment(code)) add(landing, 3, "Hands over the purchase to anyone who opens this page. Let Stripe's message do it");
  const json = lineOf(/app\.use\(\s*(?:express|bodyParser)\.json\((?:\s*|\{(?![^\n]*(?:verify|type)\s*:)[^\n]*\})\)\s*\)/), raw = lineOf(/webhook.*(?:express|bodyParser)\.raw\(/i);
  if (json >= 0 && raw > json) add(json, 1, "Reads every request as JSON before the Stripe route, so real messages fail the signature check");
  const parsed = lineOf(/constructEvent(?:Async)?\(\s*(?:req|request)\.body\b/);
  if (parsed >= 0 && !/\.raw\(|bodyParser\s*:\s*false|rawBody|addContentTypeParser/.test(code) && (json >= 0 && json < parsed || /(?:^|\/)pages\/api\//.test(name))) add(parsed, 1, "Checks the signature against a body that was already read as JSON, so real messages fail. Use the raw bytes");

  // A price read off the request, then handed to Stripe under its own name by the same route.
  lines.forEach((_, i) => {
    const from = lines.slice(i, i + 8).join("\n").match(new RegExp(String.raw`^\s*(?:export\s+)?(?:const|let|var)\s*\{([^{}]*)\}\s*(?::\s*(?:\{[^{}]*\}|[\w.<>\[\]]+)\s*)?=\s*(?:${BODY})`))
      ?? (/^\s*(?:const|let|var)\s+(\w+)(?:\s*:\s*\w+)?\s*=\s*(?:(?:Number|parseInt|parseFloat|String|Math\.\w+)?\(\s*)*(?:(?:(?:req|request)\.(?:body|query)|body)\.|(?:formData|searchParams)\.get\(\s*["'])(?:(?:unit_?)?amount|price|total)(?:_?in)?_?(?:cents|usd|dollars)?\b(?!\w)/i.exec(lines[i]))
      ?? (/^\s*["']use server["']/.test(code) ? /^export\s+async\s+function\s+\w+\(([^)]*)\)/.exec(lines[i])?.map((m) => m.replace(/:\s*[^,]+/g, "")) : null);
    const names = (from?.[1].split(",") ?? []).map((n) => n.split(":").pop().split("=")[0].trim()).filter((n) => PRICE.test(n));
    if (!names.length) return;
    const after = lines.slice(i + 1, i + 80), end = after.findIndex((l) => ROUTE.test(l));
    const route = lines.slice(i, i + 1 + (end < 0 ? after.length : end));
    const start = route.findIndex((l) => /(?:paymentIntents|sessions|prices)\.create\(/.test(l));
    if (start < 0) return;
    // Comparing it with the server's own price first is fine, and so is refusing any amount that isn't on a list.
    if (route.slice(0, start).some((l) => new RegExp(`!\\s*\\w+\\[\\s*(?:${names.join("|")})\\s*\\]|!\\s*\\w+\\.(?:includes|has)\\(\\s*(?:${names.join("|")})\\s*\\)`).test(l))) return;
    if (route.slice(0, start).some((l) => new RegExp(`\\b(?:${names.join("|")})\\s*!==?\\s*[a-z_]\\w*[.\\[(]`, "i").test(l))) return;
    const passed = new RegExp(`\\b(?:unit_amount|amount)\\s*:\\s*[^,}]*\\b(?:${names.join("|")})\\b${names.some((n) => /^(?:unit_)?amount$/.test(n)) ? "|[{,]\\s*(?:unit_)?amount\\s*[,}]|^\\s*(?:unit_)?amount\\s*,\\s*$" : ""}`);
    const at = route.findIndex((l, k) => k >= start && k < start + 15 && passed.test(l));
    if (at >= 0) add(i + at, 5, "The buyer's browser sets the price");
  });

  lines.forEach((l, i) => {
    if (/idempotency_?key/i.test(l) && FRESH.test(l) && /stripe|(?:paymentIntents|sessions|charges|refunds|transfers|subscriptions|payouts)\.create\(/i.test(lines.slice(Math.max(0, i - 12), i + 12).join("\n"))) add(i, 3, "The repeat-protection key is made fresh each time, so a double-click can start two payments. Use an ID made once, when the checkout opens");
    if ((/\b(?:unit_amount|amount)\s*:\s*(?:(?:Number|parseInt|parseFloat|Math\.\w+)\(\s*)*(?:req\.|request\.)?(?:body|query)\./.test(l) && /unit_amount|(?:paymentIntents|sessions|charges|prices)\.create\(/.test(lines.slice(Math.max(0, i - 25), i + 1).join("\n"))) || /line_items\s*:\s*(?:(?:req|request)\??\.)?body\??\.\w+(?!.*\.map\()/.test(l) || /(?:charges|paymentIntents|sessions)\.create\(\s*(?:req|request)\.body\s*[,)]/.test(l)) add(i, 5, "The buyer's browser sets the price");
  });
  // A cart that arrives with its own prices: items.map((item) => ... unit_amount: item.price).
  const carts = [...code.matchAll(new RegExp(String.raw`\{([^{}]*)\}\s*(?::[^=;]*)?=\s*(?:${BODY})`, "g"))].flatMap((m) => m[1].split(",").map((n) => n.split(":").pop().trim())).filter((n) => /^\w+$/.test(n));
  lines.forEach((l, i) => {
    const m = l.match(/\b(\w+)\.map\(\s*(?:async\s*)?\(?\s*(\w+)/);
    if (!m || !carts.includes(m[1])) return;
    const own = new RegExp(`\\b(?:unit_amount|amount)\\s*:[^,\\n]*\\b${m[2]}\\.\\w*(?:price|amount|cost)`, "i");
    const at = lines.slice(i, i + 20).findIndex((x) => own.test(x));
    if (at >= 0) add(i + at, 5, "The buyer's browser sets the price");
  });

  for (const [, key] of code.matchAll(/idempotencyKey\s*:\s*(\w+)\s*[,}\n]/g)) {
    const at = lineOf(new RegExp(`\\b(?:const|let)\\s+${key}\\s*=(?!.*(?:useRef|useState|useMemo)).*(?:(?<!Math\\.floor\\(\\s*)Date\\.now\\(|Math\\.random\\(|randomUUID\\(|\\buuid(?:v\\d)?\\(|\\bv4\\(|nanoid\\()`));
    if (at >= 0 && !/idempotency_?key/i.test(lines[at])) add(at, 3, "The repeat-protection key is made fresh each time, so a double-click can start two payments. Use an ID made once, when the checkout opens");
  }

  lines.forEach((l, i) => {
    // Credits written into the payment by the browser, and nothing charging for them.
    const n = l.match(/\bmetadata\s*:.*\b\w*(?:credit|token)s\s*:\s*(?:(?:String|Number)\()?(?:req\.|request\.)?body\.(\w+)/i)?.[1];
    if (n && (code.match(new RegExp(`\\bbody\\.${n}\\b`, "g")) ?? []).length === 1) add(i, 5, "The buyer's browser sets how many credits they get");
  });
  // app.use(requireAuth) covers the routes below it, or only the ones under its path.
  const guards = lines.flatMap((l, i) => { const m = l.match(/\.(?:use|addHook)\(\s*(?:['"`]([^'"`]*)['"`]\s*,)?(.*)/); return m && m[2] && !/^\s*['"`]on(?:Response|Send|Close)/.test(m[2]) && (SIGNED_IN.test(m[2]) || /\b\w*(?:requireSign|ensureLogged|isLogged)\w*/i.test(m[2])) ? [[i, (m[1] ?? "").replace(/\/?\*$/, "")]] : []; });
  const guarded = (i, route) => guards.some(([at, p]) => at < i && (/^(?:on|pre)/.test(p) || route.startsWith(p)));
  const STAFF = /admin|staff|internal|service_?role|api[-_]?key|cron/i;
  // Signed in as one person, paying another: the user comes from the request.
  lines.forEach((l, i) => {
    if (!ROUTE.test(l) || /webhook/i.test(l)) return;
    const b = block(i);
    if (!ADDS.test(b) || STAFF.test(b) || !(SIGNED_IN.test(b) || guarded(i, l.match(ROUTE)[1]))) return;
    if (/\{[^{}]*\buser_?id\b[^{}]*\}\s*=\s*(?:req|request)\.body|\b(?:req|request)\.body\.user_?id\b/i.test(b) && !/!==?\s*(?:req|request)\.user|(?:req|request)\.user[\w.?!]*\s*!==?/.test(b)) add(i, 5, "Gives credits to whichever user the request names. Take the user from their sign-in");
  });
  // Every exported function in a "use server" file can be called by anyone, whether or not a page uses it.
  if (/^\s*['"]use server['"]/.test(code) && !SIGNED_IN.test(code) && !STAFF.test(code)) lines.forEach((l, i) => {
    if (/^export\s+(?:async\s+function|const)\s/.test(l) && block(i).split("\n").slice(1).some((x) => ADDS.test(x))) add(i, 5, "Anyone can call this function directly, and it adds credits with no sign-in check found");
  });

  const starts = lines.map((l, i) => [i, l.match(ROUTE)?.[1]]).filter(([, p]) => p);
  const next = name.match(/(?:^|\/)(?:(?:app|pages)\/(api\/.+?)|app\/(.+?)\/route|netlify\/functions\/(.+?))(?:\/route|\/index)?\.[jt]sx?$/);
  const path = next && (next[1] ?? next[2] ?? next[3]);
  if (next && /POST|PUT|PATCH|DELETE|handler/.test(code)) starts.push([Math.max(0, lineOf(/POST|PUT|PATCH|DELETE|handler/)), "/" + path]);
  starts.forEach(([i, route], k) => {
    const body = lines.slice(i, next ? undefined : Math.min(starts[k + 1]?.[0] ?? lines.length, i + 150)).join("\n");
    if (!(MONEY.test(route) || /refunds\.create|billingPortal/.test(body)) || /hook/i.test(route) || /webhook/i.test(lines[i]) || /constructEvent|\.raw\(/.test(body.split("\n").slice(0, next ? undefined : 4).join("\n")) || /constructEvent|parseEventNotification/.test(body)) return;
    const paysOnly = /(?:sessions|paymentIntents|charges)\.create\(/.test(body) && !/subscriptions\.|refunds?\.|customer_?id|user_?id|subscription_?id|payment_?method_?id|\bmetadata\s*:\s*metadata|\bmetadata\s*,|billingPortal/i.test(body);
    if (paysOnly || /\b501\b/.test(body) && !/stripe\.\w+|\bawait\b/i.test(body)) return;
    const changes = WRITES.test(body) || MAKES.test(body) || body.split("\n").some((l) => ADDS.test(l)) || /\.save\(|refund/i.test(body);
    if (/verif|status/i.test(route) && (!changes || /createHmac/.test(body))) return;
    if (!next && /create[-_]?(?:stripe[-_]?)?(?:checkout|payment)[-_]?(?:session|intent)?$/i.test(route) && !/\{\s*$/.test(lines[i]) && !/user_?id|customer_?id/i.test(lines[i])) return;
    if (!SIGNED_IN.test(next ? code : body) && !guarded(i, route)) add(i, 5, `${route}: no sign-in check found`);
    else if (GIVES.test(route) && !/withAdmin|requireAdmin/.test(body)) add(i, 5, `${route}: signed-in users can call this. Can they give themselves money or credits?`);
  });
  // A server action is a public address too.
  if (/^\s*["']use server["']/.test(code) && !SIGNED_IN.test(code)) {
    const at = lineOf(/refunds\.create\(|billingPortal\.sessions\.create\(/);
    if (at >= 0) add(at, 5, "This server action has no sign-in check, and anyone can call it");
  }
  // Signed in, but acting on whichever user the request names.
  if (starts.some(([, p]) => MONEY.test(p)) && SIGNED_IN.test(code)) {
    const at = lineOf(new RegExp(`\\{[^{}]*\\buser_?id\\b[^{}]*\\}\\s*(?::[^=]*)?=\\s*(?:${BODY})`, "i"));
    if (at >= 0 && !/\buser_?id\s*!==?|!==?\s*user_?id|admin/i.test(code)) add(at, 5, "Takes the user from the request. Use the signed-in user instead");
  }
  lines.forEach((l, i) => {
    if (/\b(?:NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|REACT_APP|GATSBY|VITE|PUBLIC)_(?=\w*STRIPE)(?=\w*SECRET)\w+/.test(l)) add(i, 4, "This name puts a Stripe secret in the page every visitor downloads. Rename it, and cancel the key if it was ever live");
  });
  source.split("\n").forEach((l, i) => {
    for (const [what, rx] of KEYS.slice(0, 2)) if (realKey(l.match(rx)?.[0])) add(i, 4, `${what} written in this file. Move it out, and cancel it if anyone else has seen the file`);
  });
  return found.filter((f, i) => found.findIndex((g) => g.line === f.line && g.text === f.text) === i);
}

function checkHistory(dir) {
  const git = (...a) => spawnSync("git", ["-C", dir, "-c", "core.quotePath=false", ...a], { encoding: "utf8", maxBuffer: 2 ** 30 });
  if (git("rev-parse", "--git-dir").status) return { skipped: "There's no Git history here, so I couldn't look for old keys" };
  if (git("rev-parse", "--is-shallow-repository").stdout.trim() === "true") return { skipped: "This copy only has recent history. Run git fetch --unshallow, then try again" };
  const log = git("log", "--all", "-p", "--no-color", "--format=commit %h", "--", ":(top)", ":(top,exclude,glob)**/*-lock.*", ":(top,exclude,glob)**/*.lock");
  if (log.status) return { skipped: "Git couldn't read the history, so I couldn't look for old keys" };
  let commit = "", file = ""; const seen = new Map();
  for (const l of log.stdout.split("\n")) {
    if (l.startsWith("commit ")) commit = l.slice(7);
    else if (l.startsWith("+++ ")) file = l.slice(6);
    else if (l[0] === "+") for (const [name, rx] of KEYS) {
      const m = l.match(rx);
      if (realKey(m?.[0])) seen.set(`${name} in ${file}`, commit);
    }
  }
  return { keys: [...seen].map(([what, c]) => `${what}, commit ${c}`) };
}

// A file this user can't open is reported, so it never counts as checked.
const readOr = (p, closed) => { try { return fs.readFileSync(p, "utf8"); } catch { closed.push(p); return ""; } };

function listFiles(dir) {
  const out = [], other = [], closed = [], skip = /^(\..+|node_modules|__tests__|__mocks__|e2e|cypress|playwright|tests?|fixtures|dist|build|coverage|vendor|DerivedData)$/;
  (function walk(d) {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { closed.push(d); }
    for (const e of entries) {
      if (skip.test(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /\.[cm]?[jt]sx?$/.test(e.name) && !/(?:\.(?:test|spec|min|d)|[-_]tests?)\./.test(e.name)) out.push(p);
      else if (e.isFile() && /\.(py|rb|php|go|java|kt|cs|rs|ex|exs)$/.test(e.name) && /stripe/i.test(readOr(p, closed))) other.push(p);
    }
  })(dir);
  return { files: out, other, closed };
}

function main(dir) {
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) { console.error(`There's no folder at ${dir}`); return 2; }
  const { files: listed, other, closed } = listFiles(dir), found = [];
  const texts = new Map(listed.map((f) => [f, readOr(f, closed)]));
  const files = listed.filter((f) => !closed.includes(f));
  let payments = false, sales = 0, cards = 0;
  for (const f of files) {
    const code = texts.get(f);
    payments ||= /stripe/i.test(code);
    const live = uncomment(code);
    sales += (live.match(/checkout\.sessions\.create\(/g) ?? []).length;
    cards += (live.match(/payment_method_types\s*:\s*\[\s*['"`]card['"`]\s*,?\s*\]/g) ?? []).length;
    const near = (spec) => {
      const base = spec[0] === "." ? [path.resolve(path.dirname(f), spec)] : ["", "src"].map((d) => path.join(dir, d, spec.replace(/^[@~]\//, "")));
      // TypeScript often imports "./payment.js" when the file is payment.ts.
      const at = base.flatMap((b) => [b, b.replace(/\.[cm]?js$/, "")]).flatMap((b) => ["", ".ts", ".tsx", ".js", ".mjs", ".cjs", "/index.ts", "/index.js"].map((x) => b + x)).find((x) => files.includes(x));
      return at ? texts.get(at) : "";
    };
    found.push(...checkFile(path.relative(dir, f), code, near));
  }
  // If every checkout takes cards only, there are no slow bank payments to wait for.
  if (sales && cards >= sales) found.splice(0, found.length, ...found.filter((f) => !/paid or not/.test(f.text)));
  const history = checkHistory(dir);
  for (const k of history.keys ?? []) console.log(`FIX    ${k}: cancel this key today. Deleting the file doesn't remove it.`);
  for (const f of found) console.log(`LOOK   ${f.file}:${f.line}  ${f.text} (see ${f.rule === 5 ? "\"Who can call it\"" : `mistake ${f.rule}`})`);
  if (history.skipped) console.log(`SKIP   ${history.skipped}`);
  if (other.length) console.log(`SKIP   Stripe also appears in ${other.slice(0, 3).map((f) => path.relative(dir, f)).join(", ")}${other.length > 3 ? ` and ${other.length - 3} more` : ""}. I only read JavaScript and TypeScript, so check those yourself`);
  if (closed.length) console.log(`SKIP   I couldn't open ${closed.slice(0, 3).map((f) => path.relative(dir, f) || ".").join(", ")}${closed.length > 3 ? ` and ${closed.length - 3} more` : ""}, so nothing in there was checked`);
  if (!files.length) { console.log("\nI found no JavaScript or TypeScript here, so I haven't checked any payment code."); return 1; }
  if (!payments && !found.length && !history.keys?.length) { console.log(`\n${files.length} file${files.length === 1 ? "" : "s"} read, and none of them mention Stripe. I haven't checked any payment code.`); return 1; }
  const n = found.length + (history.keys?.length ?? 0);
  console.log(`\n${files.length} file${files.length === 1 ? "" : "s"} read, ${n} thing${n === 1 ? "" : "s"} to look at.${n ? "" : " That doesn't prove your payments are safe. It means these checks found nothing."}`);
  return n || history.skipped || other.length || closed.length ? 1 : 0;
}
module.exports = { checkFile, checkHistory };
if (require.main === module) {
  process.exit(main(path.resolve(process.argv[2] ?? ".")));
}
