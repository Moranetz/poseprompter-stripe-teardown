// The payment code I'd start with today. Needs an Express app, Firebase Admin and Stripe around it.
const PACKAGES = { 50: { credits: 50, price: 600 }, 100: { credits: 100, price: 1200 } };

// Mistake 4: refuse to start with half the keys from test and half from live.
function checkKeys({ secret, publishable, webhookSecret, live }) {
  const want = live ? "live" : "test";
  if (!secret?.startsWith(`sk_${want}_`)) throw new Error(`Expected a ${want} secret key`);
  if (!publishable?.startsWith(`pk_${want}_`)) throw new Error(`Expected a ${want} publishable key`);
  if (!webhookSecret) throw new Error("Webhook secret is missing");
}

// userId comes from the signed-in session, never from the request body.
// checkoutId is made once when the buyer opens the checkout, so a double-click sends the same one.
async function startPayment({ stripe, userId, packageId, checkoutId }) {
  const pack = Object.hasOwn(PACKAGES, packageId) && PACKAGES[packageId];
  if (!userId || !pack || !checkoutId) return { status: 400 };
  const intent = await stripe.paymentIntents.create(
    { amount: pack.price, currency: "usd", metadata: { userId, packageId: String(packageId) }, automatic_payment_methods: { enabled: true } },
    { idempotencyKey: `${userId}:${packageId}:${checkoutId}` }
  );
  return { status: 200, clientSecret: intent.client_secret };
}

// Mistakes 1 and 3. rawBody must be the untouched bytes: use express.raw() on this route.
async function handleNotice({ stripe, db, increment, rawBody, signature, webhookSecret }) {
  if (!webhookSecret) return { status: 500 };
  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return { status: 400 };
  }
  if (event.type !== "payment_intent.succeeded") return { status: 200 };

  const paid = event.data.object;
  const { userId, packageId } = paid.metadata;
  const pack = Object.hasOwn(PACKAGES, packageId) && PACKAGES[packageId];
  if (!userId || !pack || paid.amount_received !== pack.price) {
    console.error(`Payment ${paid.id} needs a person to look at it`);
    return { status: 200 };
  }
  try {
    await db.runTransaction(async (t) => {
      // create() fails if this payment was already recorded, and then the credits aren't added either.
      t.create(db.collection("payments").doc(paid.id), { userId, packageId, amount: paid.amount_received });
      t.set(db.collection("users").doc(userId), { credits: increment(pack.credits) }, { merge: true });
    });
  } catch (error) {
    if (error.code !== 6) throw error; // 6 means it already exists. Anything else should fail so Stripe sends it again.
  }
  return { status: 200 };
}

module.exports = { PACKAGES, checkKeys, startPayment, handleNotice };
