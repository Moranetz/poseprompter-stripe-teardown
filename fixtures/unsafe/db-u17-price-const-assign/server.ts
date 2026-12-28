import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
const app = express();
app.use(express.json());
app.post("/api/checkout", requireAuth, async (req, res) => {
  const amount = req.body.amount;
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd", metadata: { userId: req.user.id } });
  res.json({ clientSecret: intent.client_secret });
});
