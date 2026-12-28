// For a payment form on your own page. If you use Stripe Checkout, start with checkout.js.
// Needs an Express app, Firebase Admin and Stripe around it.
const PACKAGES = { 50: { credits: 50, price: 600 }, 100: { credits: 100, price: 1200 } };

// Mistake 4: refuse to start with half the keys from test and half from live.
function checkKeys({ secret, publishable, webhookSecret, live }) {
  const want = live ? "live" : "test";
  // Stripe now suggests limited keys, which start with rk_. Either kind works here.
  if (!new RegExp(`^[sr]k_${want}_`).test(secret ?? "")) throw new Error(`Expected a ${want} secret key`);
  if (!publishable?.startsWith(`pk_${want}_`)) throw new Error(`Expected a ${want} publishable key`);
  if (!webhookSecret?.startsWith("whsec_")) throw new Error("Webhook secret is missing, or isn't one");
}

// userId comes from the signed-in session, never from the request body.
// checkoutId is made once when the buyer opens the checkout, so a double-click sends the same one.
async function startPayment({ stripe, userId, packageId, checkoutId }) {
  const pack = Object.hasOwn(PACKAGES, packageId) && PACKAGES[packageId];
  if (!userId || !pack || !checkoutId) return { status: 400 };
  // The credits and price go along with the payment. If you change PACKAGES tomorrow, today's buyer still gets today's deal.
  const intent = await stripe.paymentIntents.create(
    { amount: pack.price, currency: "usd", metadata: { userId, packageId: String(packageId), credits: String(pack.credits), price: String(pack.price) }, automatic_payment_methods: { enabled: true } },
    { idempotencyKey: `${userId}:${packageId}:${checkoutId}` }
  );
  return { status: 200, clientSecret: intent.client_secret };
}

// Mistakes 1 and 3. rawBody must be the untouched bytes: use express.raw({ type: "application/json" }) on this route.
// live is the same true or false you gave checkKeys.
async function handleNotice({ stripe, db, increment, rawBody, signature, webhookSecret, live }) {
  if (!webhookSecret) return { status: 500 };
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    // If every message lands here, the body was probably read as JSON first, or the secret belongs to another webhook.
    console.error(`Refused a message on the Stripe route: ${error.message}`);
    return { status: 400 };
  }
  if (event.object !== "event") {
    console.error("This webhook sends thin events. Create one that sends snapshot events.");
    return { status: 400 };
  }
  if (event.livemode !== Boolean(live)) {
    console.error(`Ignored a ${event.livemode ? "live" : "test"} message: this server is set to ${live ? "live" : "test"}`);
    return { status: 200 };
  }
  if (event.type !== "payment_intent.succeeded") return { status: 200 };

  const paid = event.data.object;
  const { userId, packageId } = paid.metadata;
  // Only your server can write these, and Stripe signed them.
  // Payments started before you wrote the deal down fall back to today's list.
  const pack = Object.hasOwn(PACKAGES, packageId) && PACKAGES[packageId];
  const credits = Number(paid.metadata.credits ?? pack.credits), price = Number(paid.metadata.price ?? pack.price);
  if (!userId) {
    console.error(`Payment ${paid.id} has no buyer attached, so no credits were added`);
    return { status: 200 };
  }
  if ( !(credits > 0) || !(price > 0) || paid.amount_received !== price || paid.currency !== "usd") {
    console.error(`Payment ${paid.id} needs a person to look at it`);
    // Someone paid and got nothing, so leave more than a log line behind.
    await db.collection("paymentsToReview").doc(paid.id).set({ userId, amount: paid.amount_received, currency: paid.currency });
    return { status: 200 };
  }
  try {
    await db.runTransaction(async (t) => {
      // create() fails if this payment was already recorded, and then the credits aren't added either.
      t.create(db.collection("payments").doc(paid.id), { userId, packageId, amount: paid.amount_received });
      t.set(db.collection("users").doc(userId), { credits: increment(credits) }, { merge: true });
    });
  } catch (error) {
    if (error.code !== 6) throw error; // 6 means it already exists. Anything else should fail so Stripe sends it again.
  }
  return { status: 200 };
}

module.exports = { PACKAGES, checkKeys, startPayment, handleNotice };
