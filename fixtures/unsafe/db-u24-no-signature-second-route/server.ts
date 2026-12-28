import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { knex } from "./db";
const app = express();
app.post("/webhook/stripe", express.raw({ type: "application/json" }), async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "invoice.paid") await knex("subscriptions").where({ customer: event.data.object.customer }).update({ status: "active" });
  res.json({ received: true });
});
app.post("/webhook/stripe-connect", express.json(), async (req, res) => {
  const event = req.body;
  if (event.type === "checkout.session.completed") {
    await knex("orders").where({ id: event.data.object.metadata.orderId }).update({ status: "paid" });
  }
  res.json({ received: true });
});
