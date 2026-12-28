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
    await knex.transaction(async (trx) => {
      const rows = await trx("payments").insert({ id: intent.id, user_id: userId }).onConflict("id").ignore().returning("id");
      if (rows.length) await trx("users").where({ id: userId }).increment("credits", credits);
    });
  }
  res.json({ received: true });
});
app.use(express.json());
app.listen(3000);
