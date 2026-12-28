import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
import { User } from "./models/User";
const app = express();
app.use(express.json());
app.post("/api/payment/confirm", requireAuth, async (req, res) => {
  const intent = await stripe.paymentIntents.retrieve(req.body.paymentIntentId);
  if (intent.status !== "succeeded") return res.status(400).json({ error: "Not paid" });
  const user = await User.findById(req.user.id);
  user.credits += Number(intent.metadata.credits);
  await user.save();
  res.json({ credits: user.credits });
});
