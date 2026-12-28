import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
const app = express();
app.use(express.json());
app.post("/api/checkout", requireAuth, async (req, res) => {
  const intent = await stripe.paymentIntents.create({
    amount: Math.round(req.body.price * 100),
    currency: "usd",
  });
  res.json({ clientSecret: intent.client_secret });
});
