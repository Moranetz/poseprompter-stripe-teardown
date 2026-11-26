# PosePrompter Stripe Teardown

> A founder's open-source teardown of a production Stripe integration: Payment Intents + Stripe Elements + signed webhooks + Firestore credit ledger. The architecture, the four mistakes I made in production, and the patterns I'd share with another founder shipping their first integration.

This repo extracts and documents the Stripe integration I built and shipped in [PosePrompter](https://github.com/moranetz/PosePrompter) — a credits-based AI image-generation product on React + Firebase. The integration is real, in production, and processes real revenue. This teardown exists so the next founder integrating Stripe doesn't have to re-discover what cost me a weekend each.

## What's inside

- [Architecture overview](#architecture) — the 5 components and how they communicate
- [Sequence diagram of one successful charge](#a-charge-end-to-end)
- [The four mistakes](#the-four-mistakes-i-made-in-production) — ranked by how much each almost cost me
- [Code excerpts](src/) — the load-bearing parts of `server.js`, `StripeProvider.jsx`, and `BuyCreditsModal.jsx`, with explanatory comments
- [What I'd do differently next time](#what-id-do-differently-next-time)

## Architecture

```
┌─────────────────┐         ┌─────────────────┐         ┌─────────────────┐
│  React (Vite)   │         │  Express API    │         │     Stripe      │
│  ─ StripeProv   │  HTTPS  │  /create-PI     │  HTTPS  │  Payment Intents│
│  ─ BuyCredits   ├────────►│  /webhook       ├────────►│  Webhooks       │
│  ─ PaymentEl    │         │  /confirm       │         │                 │
└────────┬────────┘         └────────┬────────┘         └────────┬────────┘
         │                           │                           │
         │  Firebase Auth ID token   │                           │
         │                           │                           │
         ▼                           ▼                           │
┌─────────────────┐         ┌─────────────────┐                  │
│  Firebase Auth  │         │ Firebase Admin  │◄─────────────────┘
│  (frontend)     │         │  ─ Firestore TX │   webhook fires after
│                 │         │  ─ ID-as-lock   │   payment_intent.succeeded
└─────────────────┘         └────────┬────────┘
                                     │
                                     ▼
                            ┌─────────────────┐
                            │  Firestore      │
                            │  ─ users/{uid}  │
                            │    .gems        │
                            │  ─ transactions │
                            │    /{piId}      │
                            └─────────────────┘
```

**Five components:**
1. **`StripeProvider.jsx`** — wraps the React app with Stripe Elements context, configured once at app boot with the publishable key and a custom dark-theme appearance
2. **`BuyCreditsModal.jsx`** — the actual checkout UX: package picker → server creates payment intent → Stripe Elements form → confirmation
3. **`server.js` (Express)** — three load-bearing endpoints: `POST /api/create-payment-intent`, `POST /api/stripe/webhook`, `POST /api/confirm-payment`
4. **Stripe** — Payment Intents + signed webhooks
5. **Firestore (via Firebase Admin)** — atomic credit ledger using transactions; payment-intent-ID-as-document-ID for true webhook idempotency

## A charge, end to end

```
User clicks a credit package
        │
        ▼
[Frontend] BuyCreditsModal.handleSelectPackage(pkg)
        │
        ├──► GET old credit balance from Firestore (for UI delta later)
        │
        └──► POST /api/create-payment-intent { amount, packageId, userId }
                │
                ▼
        [Server] stripe.paymentIntents.create({ amount, metadata: { userId, credits } })
                │   with idempotencyKey = `${userId}-${packageId}-${Date.now()}`
                │
                └──► returns clientSecret to frontend

[Frontend] Receives clientSecret
        │
        ▼
[Frontend] Mounts <Elements clientSecret={...}> with PaymentForm child
        │
        ▼
User enters card, clicks Pay
        │
        ▼
[Frontend] stripe.confirmPayment({ elements, redirect: 'if_required' })
        │
        ▼
Stripe processes the payment
        │
        ├──► Returns { paymentIntent: { status: 'succeeded' } } to frontend
        │      (frontend shows confetti + optimistic balance update,
        │       but does NOT grant credits — the webhook does that)
        │
        └──► Asynchronously fires payment_intent.succeeded webhook
                │
                ▼
        [Server] POST /api/stripe/webhook
                │
                ├──► Verify signature: stripe.webhooks.constructEvent(rawBody, sig, secret)
                │
                ├──► Open Firestore transaction
                │      ├──► Read transactions/{paymentIntent.id} as the LOCK
                │      │     └──► If exists with status='completed', already processed; abort
                │      │
                │      ├──► Read users/{userId}, compute newBalance = current + credits
                │      │
                │      ├──► transaction.update(users/{userId}, { gems: newBalance })
                │      │
                │      └──► transaction.set(transactions/{paymentIntent.id},
                │              { status: 'completed', ... },
                │              { merge: false })  // overwrites; the read above is the guard
                │
                └──► Return 200 to Stripe (Stripe stops retrying)

[Frontend] Polls Firestore for actual updated balance with retries (5 attempts, 1s apart)
        │
        ▼
[Frontend] Dispatches window 'creditsUpdated' event so the Header credit pill updates
        │
        ▼
User sees new balance, modal stays open until they dismiss
```

## The four mistakes I made in production

Ranked by how much each one almost cost me — money, trust, or sleep.

### 4. Test vs. live keys (cost: a Saturday)

The first time I deployed, I had a `pk_test_*` in my frontend `.env.local` and a `sk_live_*` in my server `.env`. The frontend created payment intents that the server tried to confirm against the live Stripe account, which had no record of them. Charges silently failed with a generic Stripe error message.

**The fix** ([server.js:29–33](src/server-snippets.js)):
```js
if (!process.env.STRIPE_SECRET_KEY) {
  console.error('ERROR: STRIPE_SECRET_KEY is not set in environment variables!');
  process.exit(1);
}
```

I added a startup check that refuses to boot the server without the key. Combined with naming env files explicitly per-environment (`.env.development`, `.env.production`) and never sharing the same prefix across both, this category of mistake hasn't recurred.

**What I'd really recommend:** verify the key shape matches the environment at startup. `sk_live_*` should never load in development; `sk_test_*` should never load in production. Three lines of code:

```js
const expectsLive = process.env.NODE_ENV === 'production';
const isLiveKey = process.env.STRIPE_SECRET_KEY.startsWith('sk_live_');
if (expectsLive !== isLiveKey) {
  throw new Error(`Stripe key/environment mismatch: NODE_ENV=${process.env.NODE_ENV}, key=${isLiveKey ? 'live' : 'test'}`);
}
```

### 3. Webhook handler that wasn't idempotent (cost: 7 duplicated credit grants on one user)

Stripe retries webhooks on any non-2xx response, on network timeouts, and sometimes on success if it didn't see your 200 in time. My first webhook handler granted credits inside a Firestore transaction but used `db.collection('transactions').add({...})` for the audit log — auto-generated ID, no uniqueness constraint. Two concurrent webhook deliveries each ran the transaction, each granted credits, each logged a transaction. The user got their credits 7 times before I noticed.

**The fix** ([server.js:750–810](src/server-snippets.js)): use the payment intent ID as the transaction document's ID and read it inside the transaction before granting anything. If two deliveries race, Firestore lets one transaction commit first; the other waits for it or is retried, then reads `status: 'completed'` and stops:

```js
await db.runTransaction(async (transaction) => {
  // Try to claim the lock document. If it exists, abort.
  const transactionRef = db.collection('transactions').doc(paymentIntent.id);
  const txDoc = await transaction.get(transactionRef);

  if (txDoc.exists && txDoc.data().status === 'completed') {
    throw new Error('Already processed');
  }

  // Add credits in the same transaction
  const userRef = db.collection('users').doc(userId);
  const userDoc = await transaction.get(userRef);
  // ... compute newBalance ...
  transaction.update(userRef, { gems: newBalance });

  // Write the lock document. set() overwrites; the transactional read above is the guard.
  transaction.set(transactionRef, {
    paymentIntentId: paymentIntent.id,
    status: 'completed',
    /* ... */
  }, { merge: false });
});
```

The pattern is: **the document ID is the idempotency key, and the transaction reads it before it writes**. I had the mechanism wrong in an earlier version of this teardown. `set()` with `{ merge: false }` does not fail when the document exists, it overwrites it, so the thing that actually stops the second grant is the transactional read. Want the database itself to refuse a duplicate? Use `transaction.create(transactionRef, {...})`. It fails when the document already exists.

### 2. Race between client confirmation and server fulfillment (cost: 3 angry support emails)

This one isn't documented in any quickstart. The flow is:

1. Stripe finishes processing the payment
2. Stripe returns `{ paymentIntent: { status: 'succeeded' } }` to the frontend
3. The frontend updates the UI optimistically: "Payment successful!"
4. **Asynchronously** Stripe fires the webhook to the server
5. The server grants credits in Firestore
6. The frontend reads Firestore and shows the new balance

If the user refreshes the page between steps 3 and 5, they see "you paid" but their balance hasn't updated yet. Three users emailed me thinking they'd been charged but not credited.

**The fix** ([BuyCreditsModal.jsx:148–197](src/buy-credits-snippet.js)): poll Firestore with retries after the optimistic confirmation, and dispatch a custom event when the actual balance lands so other components (like the header credit pill) can update reactively:

```jsx
// Optimistic update first — show the user a number immediately
const expectedNewBalance = previousBalance + creditsToAdd;
setNewCredits(expectedNewBalance);
window.dispatchEvent(new CustomEvent('creditsUpdated', {
  detail: { credits: expectedNewBalance }
}));

// Then poll for the actual balance with retries (webhook may take 2-5s)
let retryCount = 0;
const fetchActualBalance = async () => {
  const profile = await getUserProfile(user.uid);
  const actualCredits = profile?.gems ?? 0;
  if (actualCredits >= expectedNewBalance) {
    setNewCredits(actualCredits);  // converged
    window.dispatchEvent(new CustomEvent('creditsUpdated', { detail: { credits: actualCredits } }));
  } else if (retryCount < 5) {
    retryCount++;
    setTimeout(fetchActualBalance, 1000);
  }
};
setTimeout(fetchActualBalance, 2000);
```

The general principle: **the client reports what it saw. The server reports what is true. Reconcile.**

### 1. Webhook signature verification I "would do later" (cost: nothing yet, would have cost everything)

I shipped the first version with `webhookSecret` not configured and a `console.warn` instead of a hard failure. Anyone who knew the URL could have POSTed a fake `payment_intent.succeeded` event with any user ID and any amount and granted themselves arbitrary credits. The credit had nominal value to me, but the principle generalizes: an unverified webhook can grant ANY irreversible state change in your application.

**The fix** ([server.js:707–724](src/server-snippets.js)) — set the webhook secret from your Stripe dashboard, verify on every event, and FAIL CLOSED if the secret isn't configured:

```js
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    return res.status(500).send('Webhook secret not configured');  // FAIL CLOSED
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }
  // ... handle event ...
});
```

**Crucially:** the route MUST use `express.raw()`, not `express.json()`. Stripe's signature is computed over the raw bytes; if Express has already parsed the JSON, the signature won't match and every legitimate webhook will fail verification. This is the second thing people get wrong after forgetting to verify at all.

## What I'd do differently next time

If I were starting today, in order of leverage:

1. **Use Stripe Checkout, not Payment Elements, until you've shipped twice.** Checkout is a hosted form that handles the entire client-side flow including 3DS. Elements gives you control but introduces three of the four mistakes above. The control isn't worth it on integration #1.
2. **Use Stripe's CLI (`stripe listen`) for local webhook development from day one.** I didn't, and I lost two days debugging webhooks-that-never-fired-because-they-couldn't-reach-localhost.
3. **Set up the Firestore indexes the credit-balance polling needs BEFORE you deploy.** I deployed without an index on `transactions.userId + createdAt`, and the polling timed out for the first few users.
4. **Treat the webhook handler as the only source of truth for credit grants.** The legacy `/api/confirm-payment` endpoint in the code is a fallback I shouldn't have shipped — it duplicates the webhook's logic and creates a second path that needs the same idempotency guarantees. One source of truth is always cheaper to maintain than two.
5. **Write the architecture diagram BEFORE writing the second endpoint.** I drew it after I shipped, and discovered three places where the system did the same thing two ways. They became technical debt I had to refactor under load.

## How this maps to the founder I want to be selling to

I'm preparing to interview for an Account Executive role at Stripe (Funded Startups). The reason I'm publishing this teardown is that almost every prospect a Funded AE talks to is a founder about to live the same four mistakes. Knowing the mistakes from inside the integration is different from knowing them from a deck. The deck never makes you feel stupid at 2am.

If you're a founder integrating Stripe right now and stuck on any of these: my DMs are open.

→ [LinkedIn](https://linkedin.com/in/marionmoranetz)

## License

MIT — see [LICENSE](LICENSE).

The code excerpts in this repo are pulled from PosePrompter and adapted for clarity. The architectural decisions are mine; the bugs are mine; the fixes are mine.

## Cite

If this saved you a weekend:

```
Moranetz, M. (2026). PosePrompter Stripe Teardown: A Founder's Production Integration Notes.
https://github.com/moranetz/poseprompter-stripe-teardown
```
