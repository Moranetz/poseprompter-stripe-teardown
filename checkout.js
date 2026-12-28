// The Stripe Checkout version of payments.js. Same surroundings: an Express app, Firebase Admin and Stripe.
// Send Stripe's messages to handleCheckoutNotice, with these events switched on:
//   checkout.session.completed, .async_payment_succeeded, .async_payment_failed, .expired
//   refund.created, .updated, .failed    charge.dispute.created, .funds_withdrawn, .funds_reinstated, .closed
// Use snapshot events, not thin ones, and don't let any other route add credits for these payments.
const { PACKAGES, checkKeys } = require("./payments.js");

// userId comes from the signed-in session. checkoutId is made once when the buyer opens your shop page,
// so a double-click gets the same payment page twice instead of two payments.
async function startCheckout({ stripe, userId, packageId, checkoutId, siteUrl, tax = false }) {
  const pack = Object.hasOwn(PACKAGES, packageId) && PACKAGES[packageId];
  if (!userId || !pack || !checkoutId) return { status: 400 };
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: pack.price, product_data: { name: `${pack.credits} credits` } } }],
      // What this buyer was offered. If you change PACKAGES later, this sale still settles on these numbers.
      metadata: { userId, credits: String(pack.credits), price: String(pack.price) },
      allow_promotion_codes: true,
      automatic_tax: { enabled: tax }, // Set up Stripe Tax in the Dashboard before turning this on.
      success_url: `${siteUrl}/paid?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/shop`,
    },
    { idempotencyKey: `checkout:${userId}:${packageId}:${checkoutId}` }
  );
  // Stripe repeats its first answer for a repeated key, even after that page has expired. Make a new checkoutId.
  if (session.expires_at * 1000 <= Date.now()) return { status: 410 };
  return { status: 200, url: session.url };
}

// rawBody must be the untouched bytes: use express.raw({ type: "application/json" }) on this route.
async function handleCheckoutNotice({ stripe, db, increment, rawBody, signature, webhookSecret }) {
  if (!webhookSecret) return { status: 500 };
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    console.error(`Refused a message on the Stripe route: ${error.message}`);
    return { status: 400 };
  }
  if (event.object !== "event") {
    console.error("This webhook is set to thin events. Create one that sends snapshot events.");
    return { status: 400 };
  }
  const about = event.data.object;
  if (event.type.startsWith("checkout.session.")) {
    await settle({ stripe, db, increment, sessionId: about.id });
  } else if (/^(refund|charge\.refund|charge\.dispute)/.test(event.type) && about.payment_intent) {
    // A refund or dispute names the payment. Ask Stripe which checkout it came from.
    const { data } = await stripe.checkout.sessions.list({ payment_intent: idOf(about.payment_intent), limit: 1 });
    if (data[0]) await settle({ stripe, db, increment, sessionId: data[0].id });
  }
  return { status: 200 };
}

// For the page buyers land on after paying. It does the same work as the message, so whichever
// comes first adds the credits and the other finds nothing left to do.
async function handleReturn({ stripe, db, increment, userId, sessionId }) {
  if (!userId || !/^cs_\w+$/.test(sessionId ?? "")) return { status: 400 };
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.userId !== userId) return { status: 404 };
  return { status: 200, state: await settle({ stripe, db, increment, sessionId }) };
}

// Every message, whatever it says, leads here: ask Stripe how the payment stands now, work out how many
// credits the buyer should have from it, and add or remove the difference. Repeats, late messages and
// messages in the wrong order all end at the same number.
async function settle({ stripe, db, increment, sessionId }) {
  let result;
  await db.runTransaction(async (t) => {
    const saved = db.collection("checkouts").doc(sessionId);
    const already = (await t.get(saved)).data()?.credits ?? 0;
    // Asked after the read, inside the transaction. If two run at once, the loser starts again with fresh answers.
    result = await lookUp(stripe, sessionId);
    if (!result.userId) return;
    t.set(saved, result);
    // This can take a balance below zero when the credits were already spent. Refuse to spend below zero.
    if (result.credits !== already) {
      t.set(db.collection("users").doc(result.userId), { credits: increment(result.credits - already) }, { merge: true });
    }
  });
  return result.state;
}

async function lookUp(stripe, sessionId) {
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["line_items", "payment_intent"] });
  const { userId, credits, price } = session.metadata ?? {};
  const total = session.amount_total;
  const sale = (state, owed = 0, returned = 0) => ({ userId: userId ?? null, state, credits: owed, total, returned });

  if (session.status === "expired") return sale("expired");
  if (session.status !== "complete") return sale("open");
  // Bank payments finish days later. Until then the session is complete but unpaid.
  if (session.payment_status === "unpaid") {
    return sale(["requires_payment_method", "canceled"].includes(session.payment_intent?.status) ? "failed" : "waiting");
  }

  // Check the price before tax and discounts, which Stripe has already worked out in the total.
  const items = session.line_items.data;
  const right = items.length === 1 && items[0].quantity === 1 && items[0].price?.unit_amount === Number(price);
  if (!userId || !(Number(credits) > 0) || session.currency !== "usd" || !right) {
    console.error(`Checkout ${sessionId} needs a person to look at it`);
    return sale("check");
  }
  // A 100% discount has no payment behind it, so there is nothing to refund.
  if (!session.payment_intent || total === 0) return sale("paid", Number(credits));

  const payment_intent = session.payment_intent.id;
  const refunds = await stripe.refunds.list({ payment_intent, limit: 100 }).autoPagingToArray({ limit: 1000 });
  const disputes = await stripe.disputes.list({ payment_intent, limit: 100 }).autoPagingToArray({ limit: 1000 });
  let returned = 0;
  // A refund can fail weeks later, and then the buyer never got the money.
  for (const r of refunds) if (r.status !== "failed" && r.status !== "canceled") returned += r.amount;
  // A dispute counts while its money is out of your account. Questions from the bank and disputes you win don't.
  for (const d of disputes) {
    const moved = d.balance_transactions.reduce((sum, b) => sum + b.amount, 0);
    if (d.status !== "won" && moved < 0) returned += d.currency === session.currency ? d.amount : total;
  }
  returned = Math.min(returned, total);
  // Refund half the money and half the credits go back. Rounding favours the buyer.
  return sale(returned ? (returned === total ? "returned" : "part returned") : "paid", Math.ceil((Number(credits) * (total - returned)) / total), returned);
}

const idOf = (x) => (typeof x === "string" ? x : x.id);

module.exports = { startCheckout, handleCheckoutNotice, handleReturn, settle, checkKeys };
