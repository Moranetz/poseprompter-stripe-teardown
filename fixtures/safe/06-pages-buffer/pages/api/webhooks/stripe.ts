import { buffer } from "micro";
import Stripe from "stripe";
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  const buf = await buffer(req);
  const event = stripe.webhooks.constructEvent(buf, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET!);
  await queue.send(event);
  res.json({ received: true });
}
