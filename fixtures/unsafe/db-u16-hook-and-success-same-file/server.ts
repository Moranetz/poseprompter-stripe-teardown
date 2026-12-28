import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { prisma } from "./db";
const app = express();
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "charge.refunded") await prisma.order.update({ where: { charge: event.data.object.id }, data: { status: "refunded" } });
  res.json({ received: true });
});
app.get("/success", async (req, res) => {
  const session = await stripe.checkout.sessions.retrieve(String(req.query.session_id));
  if (session.payment_status === "paid") {
    await prisma.user.update({ where: { id: session.metadata!.userId }, data: { credits: { increment: 100 } } });
  }
  res.redirect("/dashboard");
});
