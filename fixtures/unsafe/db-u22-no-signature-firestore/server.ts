import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
const app = express();
app.use(express.json());
app.post("/webhook", async (req, res) => {
  const event = req.body;
  if (event.type === "checkout.session.completed") {
    const s = event.data.object;
    await getFirestore().doc(`payments/${event.id}`).create({ uid: s.metadata.uid });
    await getFirestore().doc(`users/${s.metadata.uid}`).update({ credits: FieldValue.increment(100) });
  }
  res.sendStatus(200);
});
