import { Hono } from "hono";
import { requireAuth } from "./auth";
import { stripe } from "./stripe";
const app = new Hono();

app.post("/checkout", requireAuth, async (c) => {
  const { amount } = await c.req.json();
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd" });
  return c.json({ clientSecret: intent.client_secret });
});
export default app;
