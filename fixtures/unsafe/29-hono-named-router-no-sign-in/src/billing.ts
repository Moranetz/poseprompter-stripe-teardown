import { Hono } from "hono";
import { stripe } from "./stripe";
export const billing = new Hono();

billing.post("/refund", async (c) => {
  const { paymentIntentId } = await c.req.json();
  await stripe.refunds.create({ payment_intent: paymentIntentId });
  return c.json({ ok: true });
});
