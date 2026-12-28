import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
const app = express();
app.use(express.json());
app.post("/api/checkout", requireAuth, async (req, res) => {
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price: process.env.CREDIT_PRICE_ID, quantity: req.body.credits }],
    metadata: { userId: req.user.id, credits: req.body.credits },
    success_url: "https://example.com/thanks",
  });
  res.json({ url: session.url });
});
