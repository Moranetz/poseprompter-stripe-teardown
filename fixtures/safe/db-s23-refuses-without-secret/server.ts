import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { pool } from "./db";
const app = express();
const secret = process.env.STRIPE_WEBHOOK_SECRET;
if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is missing");
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const payload = req.body;
  let event;
  try {
    event = stripe.webhooks.constructEvent(payload, req.headers["stripe-signature"]!, secret);
  } catch (err) {
    return res.sendStatus(400);
  }
  if (event.type === "invoice.paid") await pool.query("UPDATE subs SET status = 'active' WHERE id = $1", [event.data.object.id]);
  res.sendStatus(200);
});
