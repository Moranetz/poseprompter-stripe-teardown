import { Hono } from "hono";
import Stripe from "stripe";
const app = new Hono<{ Bindings: Env }>();

app.post("/stripe/webhook", async (c) => {
  const stripe = new Stripe(c.env.STRIPE_SECRET_KEY);
  const event = await stripe.webhooks.constructEventAsync(await c.req.text(), c.req.header("stripe-signature")!, c.env.STRIPE_WEBHOOK_SECRET);
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    await c.env.DB.prepare("UPDATE users SET credits = credits + ? WHERE id = ?")
      .bind(Number(session.metadata?.credits), session.metadata?.userId)
      .run();
  }
  return c.json({ received: true });
});
export default app;
