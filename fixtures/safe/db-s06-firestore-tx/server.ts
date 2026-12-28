import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
const db = getFirestore();
const app = express();
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return res.status(400).send("Bad signature");
  }
  if (event.type === "payment_intent.succeeded") {
    const intent = event.data.object as Stripe.PaymentIntent;
    const userId = intent.metadata.userId;
    const credits = Number(intent.metadata.credits);
    const ref = db.collection("payments").doc(intent.id);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return;
      tx.set(ref, { userId, credits });
      tx.update(db.collection("users").doc(userId), { credits: FieldValue.increment(credits) });
    });
  }
  res.json({ received: true });
});
app.use(express.json());
app.listen(3000);
