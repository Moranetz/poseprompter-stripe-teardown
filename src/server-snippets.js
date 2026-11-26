/**
 * Load-bearing excerpts from PosePrompter's `server/server.js`, with annotations.
 * The full file is ~1,600 lines including image-generation routes; this file
 * extracts only the Stripe + Firestore credit-ledger pieces.
 *
 * Original file structure preserved; sequential line numbers are illustrative.
 *
 * Stack: Express + Stripe SDK 2024-11-20 + Firebase Admin SDK
 */

import express from 'express';
import Stripe from 'stripe';
import admin from 'firebase-admin';

// ─── Mistake #4 fix: fail-closed on missing key ──────────────────────────────
//
// Refuse to boot the server if STRIPE_SECRET_KEY isn't set. Combined with
// per-environment .env files, this prevents the "test key in prod" scenario.
//
// What I'd recommend additionally: verify the key shape matches NODE_ENV.
//
//   const expectsLive = process.env.NODE_ENV === 'production';
//   const isLiveKey = process.env.STRIPE_SECRET_KEY.startsWith('sk_live_');
//   if (expectsLive !== isLiveKey) {
//     throw new Error(`Stripe key/env mismatch: env=${process.env.NODE_ENV}, key=${isLiveKey ? 'live' : 'test'}`);
//   }
if (!process.env.STRIPE_SECRET_KEY) {
  console.error('ERROR: STRIPE_SECRET_KEY is not set in environment variables!');
  process.exit(1);
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2024-11-20.acacia',
});


// ─── Credit packages: prices in cents to match Stripe's API ──────────────────
const CREDIT_PACKAGES = {
  '50':   { credits: 50,   price: 600 },    // $6.00
  '100':  { credits: 100,  price: 1200 },   // $12.00
  '200':  { credits: 200,  price: 2400 },   // $24.00
  '420':  { credits: 420,  price: 4800 },   // $48.00 (400 + 20 bonus)
  '1100': { credits: 1100, price: 12000 },  // $120.00 (1000 + 100 bonus)
  '2300': { credits: 2300, price: 24000 },  // $240.00 (2000 + 300 bonus)
};


// ─── POST /api/create-payment-intent ─────────────────────────────────────────
//
// Server-side validation: the package ID determines the price, NEVER the client.
// If you let the client pick the price, you've shipped a free-credits exploit.
//
app.post('/api/create-payment-intent', async (req, res) => {
  try {
    const { amount, creditPackage, userId } = req.body;

    if (!amount || !creditPackage) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // CRITICAL: validate the amount matches the package price defined on the SERVER.
    // The client sends both; we trust neither without cross-checking.
    const packageData = CREDIT_PACKAGES[creditPackage];
    if (!packageData) {
      return res.status(400).json({ error: `Invalid credit package: ${creditPackage}` });
    }
    if (amount !== packageData.price) {
      return res.status(400).json({
        error: `Amount ${amount} does not match package price ${packageData.price}`,
      });
    }

    // Idempotency key prevents duplicate payment intents if the client retries
    // mid-flight (network flake, double-click on the buy button, etc.).
    const idempotencyKey = `${userId || 'anonymous'}-${creditPackage}-${Date.now()}`;

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amount,
      currency: 'usd',
      // Metadata travels with the payment intent through to the webhook.
      // The webhook reads userId + credits from here, NOT from a database lookup.
      metadata: {
        userId: userId || 'anonymous',
        creditPackage: creditPackage,
        credits: packageData.credits.toString(),
      },
      automatic_payment_methods: { enabled: true },
    }, { idempotencyKey });

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
    });
  } catch (error) {
    console.error('[create-payment-intent] Error:', error);
    res.status(500).json({ error: 'Failed to create payment intent' });
  }
});


// ─── POST /api/stripe/webhook ────────────────────────────────────────────────
//
// THE TWO RULES OF THE WEBHOOK ENDPOINT:
//
// 1. Use express.raw() — Stripe signs the RAW BYTES. If Express has parsed
//    the JSON, the signature won't match and every legitimate webhook fails.
//
// 2. Verify the signature on every event. Fail closed if the secret isn't
//    set. An unverified webhook is an arbitrary-state-change-from-the-internet
//    waiting to happen.
//
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;
  try {
    if (webhookSecret) {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } else {
      // FAIL CLOSED in production. The original code logs a warning and parses
      // the raw body anyway — that's a security bug if WEBHOOK_SECRET is unset
      // in production by accident. The fix is to throw here.
      console.warn('STRIPE_WEBHOOK_SECRET not set - skipping signature verification');
      event = JSON.parse(req.body.toString());
    }
  } catch (err) {
    console.error('[webhook] Signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object;
        const userId = paymentIntent.metadata.userId;
        const creditsToAdd = parseInt(paymentIntent.metadata.credits, 10);

        if (!userId || userId === 'anonymous' || creditsToAdd <= 0) break;

        // ─── Mistake #3 fix: payment-intent-ID-as-document-ID lock ──────────
        //
        // The transaction document ID == the Stripe payment intent ID.
        // Concurrent webhook deliveries for the same intent both read that
        // document inside a transaction. Firestore lets one commit first; the
        // other waits or is retried, then reads status 'completed' and stops.
        // The read of the lock document is what makes this safe.
        //
        try {
          await db.runTransaction(async (transaction) => {
            const transactionRef = db.collection('transactions').doc(paymentIntent.id);
            const txDoc = await transaction.get(transactionRef);

            if (txDoc.exists && txDoc.data().status === 'completed') {
              throw new Error('Already processed');
            }

            // Read user, compute new balance, write atomically inside the same TX
            const userRef = db.collection('users').doc(userId);
            const userDoc = await transaction.get(userRef);

            if (!userDoc.exists) {
              transaction.set(userRef, {
                gems: creditsToAdd,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
            } else {
              const userData = userDoc.data();
              const currentCredits = Math.floor(Math.max(0, Number(userData.gems ?? userData.credits ?? 0)));
              const newBalance = currentCredits + creditsToAdd;
              transaction.update(userRef, {
                gems: newBalance,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
            }

            // Write the lock document. Note: set() with merge: false overwrites
            // an existing document; it does not fail. The guard is the
            // transactional read above. transaction.create(transactionRef, {...})
            // would add a second guard, since create() fails if the document exists.
            transaction.set(transactionRef, {
              userId,
              paymentIntentId: paymentIntent.id,
              credits: creditsToAdd,
              amount: paymentIntent.amount,
              currency: paymentIntent.currency,
              status: 'completed',
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: false });
          });
        } catch (txError) {
          // "Already processed" is the expected concurrent-delivery case.
          // ALREADY_EXISTS (code 6) is the same outcome from Firestore directly.
          // Both are fine; return 200 to Stripe so it doesn't retry.
          if (txError.message === 'Already processed' || txError.code === 6) {
            console.log(`[webhook] Payment ${paymentIntent.id} already processed; skipping.`);
            break;
          }
          // Other errors should be thrown so Stripe retries the webhook.
          throw txError;
        }
        break;
      }

      case 'payment_intent.payment_failed': {
        const failedPayment = event.data.object;
        // Log failed payment for support / analysis
        await db.collection('transactions').add({
          userId: failedPayment.metadata.userId || 'unknown',
          paymentIntentId: failedPayment.id,
          credits: 0,
          amount: failedPayment.amount,
          currency: failedPayment.currency,
          status: 'failed',
          error: failedPayment.last_payment_error?.message || 'Payment failed',
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    res.json({ received: true });
  } catch (error) {
    console.error('[webhook] Error processing event:', error);
    // 5xx tells Stripe to retry. Use this only for retryable errors;
    // for permanent errors (bad data, validation failures), return 2xx.
    res.status(500).json({ error: 'Error processing webhook' });
  }
});


// ─── Atomic credit add helper (used by both webhook and legacy confirm) ──────
//
// Wraps the read-modify-write in a Firestore transaction so concurrent
// requests can't lose credits. Always returns the new balance.
//
const addUserCredits = async (userId, amount) => {
  amount = Math.floor(Number(amount));
  if (isNaN(amount) || amount <= 0) {
    throw new Error(`Invalid credit amount: ${amount}`);
  }

  return await db.runTransaction(async (transaction) => {
    const userRef = db.collection('users').doc(userId);
    const userDoc = await transaction.get(userRef);

    if (!userDoc.exists) {
      transaction.set(userRef, {
        gems: amount,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return amount;
    }

    const userData = userDoc.data();
    const currentCredits = Math.floor(Math.max(0, Number(userData.gems ?? userData.credits ?? 0)));
    const newBalance = currentCredits + amount;

    transaction.update(userRef, {
      gems: newBalance,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return newBalance;
  });
};
