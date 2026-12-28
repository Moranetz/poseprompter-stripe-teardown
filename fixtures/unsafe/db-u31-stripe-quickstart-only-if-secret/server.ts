import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { prisma } from "./db";
const app = express();
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
app.post("/webhook", express.raw({ type: "application/json" }), async (request, response) => {
  let event = request.body;
  if (endpointSecret) {
    const signature = request.headers["stripe-signature"]!;
    try {
      event = stripe.webhooks.constructEvent(request.body, signature, endpointSecret);
    } catch (err: any) {
      console.log("Webhook signature verification failed.", err.message);
      return response.sendStatus(400);
    }
  }
  if (event.type === "payment_intent.succeeded") {
    await prisma.order.update({ where: { intentId: event.data.object.id }, data: { status: "paid" } });
  }
  response.send();
});
