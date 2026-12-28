import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
import { PACKS } from "./packs";
const app = express();
app.use(express.json());
app.post("/api/checkout", requireAuth, async (req, res) => {
  const pack = PACKS[req.body.packId];
  if (!pack) return res.status(400).end();
  const amount = pack.cents;
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd", metadata: { userId: req.user.id, packId: req.body.packId } });
  res.json({ clientSecret: intent.client_secret });
});
