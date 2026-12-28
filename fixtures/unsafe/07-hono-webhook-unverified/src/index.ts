import { Hono } from "hono";
import type Stripe from "stripe";
const app = new Hono();

app.post("/api/stripe/webhook", async (c) => {
  const event = await c.req.json<Stripe.Event>();
  if (event.type === "checkout.session.completed") await activate(event.data.object);
  return c.json({ received: true });
});
export default app;
