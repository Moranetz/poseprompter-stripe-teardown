// checkout.js connected to a server. Swap requireAuth and the shop pages for your own.
const express = require("express");
const { checkKeys, startCheckout, handleCheckoutNotice, handleReturn } = require("../checkout.js");

function createServer({ stripe, db, increment, requireAuth, keys, siteUrl }) {
  checkKeys(keys); // Won't start with half the keys from test and half from live.
  const app = express();
  const shared = { stripe, db, increment };

  // Above express.json(), because Stripe signs the exact bytes it sent.
  app.post("/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
    try {
      const { status } = await handleCheckoutNotice({ ...shared, rawBody: req.body, signature: req.headers["stripe-signature"], webhookSecret: keys.webhookSecret });
      res.sendStatus(status);
    } catch (error) {
      console.error(error.message);
      res.sendStatus(500); // Not OK, so Stripe sends it again.
    }
  });
  app.use(express.json());

  // Picked out by name. Passing on the whole body would let a buyer name someone else.
  app.post("/checkout", requireAuth, async (req, res) => {
    const { packageId, checkoutId } = req.body;
    try {
      const { status, url } = await startCheckout({ stripe, userId: req.user.id, packageId, checkoutId, siteUrl });
      res.status(status).json({ url });
    } catch (error) {
      console.error(error.message);
      res.status(502).json({ message: "We couldn't open the payment page. You haven't been charged." });
    }
  });

  const say = {
    paid: "Your credits are here.",
    waiting: "Payment received. We'll add your credits when your bank confirms it.",
    failed: "The payment didn't go through.",
  };
  app.get("/paid", requireAuth, async (req, res) => {
    try {
      const { status, state } = await handleReturn({ ...shared, userId: req.user.id, sessionId: req.query.session_id });
      res.status(status).send(say[state] ?? "We're checking this payment. Write to us if your credits don't appear.");
    } catch (error) {
      console.error(error.message);
      res.status(500).send("We're checking this payment. Reload in a minute, or write to us.");
    }
  });
  return app;
}
module.exports = { createServer };
