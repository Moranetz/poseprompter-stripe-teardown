import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { pool } from "./db";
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
    const { rowCount } = await pool.query("INSERT INTO stripe_events (id) VALUES ($1) ON CONFLICT DO NOTHING", [event.id]);
    if (!rowCount) return res.json({ received: true });
    await pool.query("UPDATE users SET credits = credits + $1 WHERE id = $2", [credits, userId]);
  }
  res.json({ received: true });
});
app.use(express.json());
app.listen(3000);
