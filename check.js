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
const ROUTE = /\b(?:app|router)\.(?:post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/;
const MONEY = /refund|credit|reward|payment|checkout|billing|subscri|payout|balance/i;
const GIVES = /refund|reward|grant|bonus|add-?credit/i;
const SIGNED_IN = /authenticat|requireAuth|requireUser|isAuth|withAuth|authMiddleware|verifyIdToken|getUser\(|getServerSession|currentUser|\bauth\(\)|getSession\(/i;
const PAID = /['"`](?:payment_intent\.succeeded|checkout\.session\.completed|invoice\.paid|invoice\.payment_succeeded)['"`]/;
const VERIFIES = /constructEvent|events\.retrieve\(|verif\w*(?:stripe|webhook|signature)|(?:stripe|webhook|signature)\w*verif/i;
const READS_BODY = /\b(?:req|request)\b[\w\s!?)]*\.\s*(?:body|rawBody|json\(|text\()/;
const ADDS = /\bincrement\s*[:(]|\$inc\b[^}]*\b\w*(?:credit|balance|token)|\b\w*(?:credit|balance|token)s?\s*\+=|\+=\s*\w*(?:credit|amount|token)|\b\w*(?:credit|balance|token)s?\s*[:=][^=>\n]*\w\s*\+\s*\w|\badd\w*(?:Credit|Token|Balance)s?\(/i;
const WRITES = /\.(?:update|updateOne|updateMany|set|insert|insertOne|upsert)\(|\bUPDATE\s+\w+\s+SET\b/;
const ONCE = /transaction|on\s*conflict|onConflict|already|processed|duplicate|fulfilled|P2002|23505|event\.id\b|unique/i;
const uncomment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/.*$/gm, "$1");

function checkFile(name, source) {
  const code = uncomment(source), lines = code.split("\n"), found = [];
  const add = (i, rule, text) => found.push({ file: name, line: i + 1, rule, text });
  const lineOf = (rx, from = 0) => lines.findIndex((l, i) => i >= from && rx.test(l));

  // Where Stripe's messages arrive: a route, a Firebase function, or a Next.js file with a webhook path.
  const stripes = (p) => /stripe/i.test(p) && /hook/i.test(p) || (/webhooks?\/?$/i.test(p) && /stripe/i.test(code));
  const file = name.replace(/(?:\/route)?\.[cm]?[jt]sx?$/, "");
  let hook = lines.findIndex((l) => {
    const p = l.match(/\.(?:post|all)\(\s*['"`]([^'"`]+)['"`]/)?.[1] ?? l.match(/(\w*webhook\w*)\s*=.*\bonRequest\b/i)?.[1];
    if (/\b\w*webhooks?\w*\.post\(/i.test(l) && /stripe/i.test(code)) return true;
    return p && (stripes(p) || (/webhook/i.test(p) && /onRequest/.test(l) && /stripe/i.test(code)));
  });
  if (hook < 0 && /(?:^|\/)(?:app|pages)\/api\//.test(name) && stripes(file)) hook = Math.max(0, lineOf(/POST|handler/));

  const paid = lineOf(PAID), verify = lineOf(/constructEvent(?:Async)?\(/);
  if (VERIFIES.test(code)) hook = -1;
  if (hook >= 0 && READS_BODY.test(code)) add(hook, 1, "Takes messages from Stripe without checking that Stripe sent them");
  // Other billing companies send "invoice.paid" too, so that name alone needs Stripe in the file.
  else if (paid >= 0 && (/stripe/i.test(code) || !/invoice/.test(lines[paid])) && !VERIFIES.test(code) && /req(?:uest)?\b/.test(code)) add(paid, 1, "Acts on a \"paid\" message without checking that Stripe sent it");
  if (verify >= 0) lines.slice(verify, verify + 20).forEach((l, i) => {
    if (/JSON\.parse\((?:req|request|raw|body|payload)/.test(l)) add(verify + i, 1, "Can accept a message with no signature. Make sure that can never happen on your live server");
  });
  const adds = lineOf(ADDS);
  if ((paid >= 0 || hook >= 0) && adds >= 0 && !ONCE.test(code)) add(adds, 3, "Adds credits, and nothing here seems to record the payment. If Stripe repeats the message, they may be added again");
  const looked = lineOf(/checkout\.sessions\.retrieve\(/), gives = looked < 0 ? -1 : lines.findIndex((l, i) => i >= looked && (WRITES.test(l) || ADDS.test(l)));
  if (gives >= 0 && verify < 0 && !ONCE.test(code)) add(gives, 3, "Hands over the purchase when the buyer comes back from paying. A refresh may give it twice, and a buyer who closes the tab may get nothing");
  const json = lineOf(/app\.use\(\s*(?:express|bodyParser)\.json\(\s*\)\s*\)/), raw = lineOf(/webhook.*(?:express|bodyParser)\.raw\(/i);
  if (json >= 0 && raw > json) add(json, 1, "Reads every request as JSON before the Stripe route, so real messages fail the signature check");

  // A price read off the request, then handed to Stripe under its own name by the same route.
  lines.forEach((_, i) => {
    const from = lines.slice(i, i + 8).join("\n").match(/^[^\n]*\{([^{}]*)\}\s*=\s*(?:req\.body|request\.body|await\s+(?:req|request)\.json\(\))/);
    const names = (from?.[1].split(",") ?? []).map((n) => n.split(":").pop().split("=")[0].trim()).filter((n) => /^(?:amount|price|unit_?amount|total)$/i.test(n));
    if (!names.length) return;
    const after = lines.slice(i + 1, i + 80), end = after.findIndex((l) => ROUTE.test(l));
    const route = lines.slice(i, i + 1 + (end < 0 ? after.length : end));
    const start = route.findIndex((l) => /(?:paymentIntents|sessions|prices)\.create\(/.test(l));
    if (start < 0) return;
    // Comparing it with the server's own price first is fine.
    if (route.slice(0, start).some((l) => new RegExp(`\\b(?:${names.join("|")})\\s*!==?\\s*[a-z_]\\w*[.\\[(]`, "i").test(l))) return;
    const passed = new RegExp(`\\b(?:unit_amount|amount)\\s*:\\s*[^,}]*\\b(?:${names.join("|")})\\b${names.some((n) => /^(?:unit_)?amount$/.test(n)) ? "|[{,]\\s*(?:unit_)?amount\\s*[,}]|^\\s*(?:unit_)?amount\\s*,\\s*$" : ""}`);
    const at = route.findIndex((l, k) => k >= start && k < start + 15 && passed.test(l));
    if (at >= 0) add(i + at, 5, "The buyer's browser sets the price");
  });

  lines.forEach((l, i) => {
    if (/idempotency_?key/i.test(l) && /Date\.now|Math\.random|randomUUID|uuid|nanoid/i.test(l)) add(i, 3, "The repeat-protection key changes every time, so a double-click can start two payments");
    if (/\b(?:unit_amount|amount)\s*:\s*(?:Number\(|parseInt\()?(?:req\.|request\.)?body\./.test(l)) add(i, 5, "The buyer's browser sets the price");
  });

  const starts = lines.map((l, i) => [i, l.match(ROUTE)?.[1]]).filter(([, p]) => p);
  const next = name.match(/(?:^|\/)(?:app|pages)\/(api\/.+?)(?:\/route)?\.[jt]sx?$/);
  if (next && /POST|PUT|PATCH|DELETE|handler/.test(code)) starts.push([Math.max(0, lineOf(/POST|PUT|PATCH|DELETE|handler/)), "/" + next[1]]);
  starts.forEach(([i, route], k) => {
    const body = lines.slice(i, next ? undefined : Math.min(starts[k + 1]?.[0] ?? lines.length, i + 150)).join("\n");
    if (!MONEY.test(route) || /webhook/i.test(route) || /constructEvent/.test(body)) return;
    if (!SIGNED_IN.test(next ? code : body)) add(i, 5, `${route}: no sign-in check found`);
    else if (GIVES.test(route)) add(i, 5, `${route}: signed-in users can call this. Can they give themselves money or credits?`);
  });
  return found;
}

function checkHistory(dir) {
  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 2 ** 30 });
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
      if (m && !/x{6,}|your[-_]|example|\.\.\.|not_a_real/i.test(m[0])) seen.set(`${name} in ${file}`, commit);
    }
  }
  return { keys: [...seen].map(([what, c]) => `${what}, commit ${c}`) };
}

function listFiles(dir) {
  const out = [], other = [], skip = /^(node_modules|\.git|dist|build|\.next|coverage|vendor|DerivedData)$/;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.test(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /\.[cm]?[jt]sx?$/.test(e.name) && !/\.(test|spec|min|d)\./.test(e.name)) out.push(p);
      else if (e.isFile() && /\.(py|rb|php|go|java|kt|cs|rs|ex|exs)$/.test(e.name) && /stripe/i.test(fs.readFileSync(p, "utf8"))) other.push(p);
    }
  })(dir);
  return { files: out, other };
}

function main(dir) {
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) { console.error(`There's no folder at ${dir}`); return 2; }
  const { files, other } = listFiles(dir), found = [];
  let payments = false;
  for (const f of files) {
    const code = fs.readFileSync(f, "utf8");
    payments ||= /stripe/i.test(code);
    found.push(...checkFile(path.relative(dir, f), code));
  }
  const history = checkHistory(dir);
  for (const k of history.keys ?? []) console.log(`FIX    ${k}: cancel this key today. Deleting the file doesn't remove it.`);
  for (const f of found) console.log(`LOOK   ${f.file}:${f.line}  ${f.text} (see ${f.rule === 5 ? "\"Who can call it\"" : `mistake ${f.rule}`})`);
  if (history.skipped) console.log(`SKIP   ${history.skipped}`);
  if (other.length) console.log(`SKIP   Stripe also appears in ${other.slice(0, 3).map((f) => path.relative(dir, f)).join(", ")}${other.length > 3 ? ` and ${other.length - 3} more` : ""}. I only read JavaScript and TypeScript, so check those yourself`);
  if (!files.length) { console.log("\nI found no JavaScript or TypeScript here, so I haven't checked any payment code."); return 1; }
  if (!payments && !found.length && !history.keys?.length) { console.log(`\n${files.length} file${files.length === 1 ? "" : "s"} read, and none of them mention Stripe. I haven't checked any payment code.`); return 1; }
  const n = found.length + (history.keys?.length ?? 0);
  console.log(`\n${files.length} file${files.length === 1 ? "" : "s"} read, ${n} thing${n === 1 ? "" : "s"} to look at.${n ? "" : " That doesn't prove your payments are safe. It means these checks found nothing."}`);
  return n || history.skipped || other.length ? 1 : 0;
}
module.exports = { checkFile, checkHistory };
if (require.main === module) {
  process.exit(main(path.resolve(process.argv[2] ?? ".")));
}
