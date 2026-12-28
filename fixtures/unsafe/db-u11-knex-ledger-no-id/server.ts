import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { knex } from "./db";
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
    // user already exists at this point
    await knex("transactions").insert({ user_id: userId, credits });
    await knex("users").where({ id: userId }).increment("credits", credits);
  }
  res.json({ received: true });
});
app.use(express.json());
app.listen(3000);
