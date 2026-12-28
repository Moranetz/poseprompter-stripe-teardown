import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { Order } from "./models/Order";
const app = express();
app.post("/webhook", express.json(), async (req, res) => {
  let event: Stripe.Event;
  const sig = req.headers["stripe-signature"];
  if (sig && process.env.STRIPE_WEBHOOK_SECRET) {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } else {
    console.warn("No webhook secret, skipping the check");
    event = req.body as Stripe.Event;
  }
  if (event.type === "checkout.session.completed") {
    await Order.updateOne({ _id: event.data.object.metadata!.orderId }, { status: "paid" });
  }
  res.json({ received: true });
});
