import express, { Request, Response } from "express";
import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
const app = express();

app.post("/webhook", express.raw({ type: "application/json" }), async (request: Request, response: Response) => {
  let event = request.body;
  if (endpointSecret) {
    const signature = request.headers["stripe-signature"] as string;
    try {
      event = stripe.webhooks.constructEvent(request.body, signature, endpointSecret);
    } catch (err) {
      return response.sendStatus(400);
    }
  }
  if (event.type === "customer.subscription.created") await activate(event.data.object);
  response.send();
});
