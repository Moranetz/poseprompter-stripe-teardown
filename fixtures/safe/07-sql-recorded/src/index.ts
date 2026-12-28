app.post("/stripe/webhook", async (c) => {
  const event = await stripe.webhooks.constructEventAsync(await c.req.text(), c.req.header("stripe-signature")!, c.env.STRIPE_WEBHOOK_SECRET);
  if (event.type === "checkout.session.completed" && event.data.object.payment_status !== "unpaid") {
    const s = event.data.object;
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO payments (session_id) VALUES (?)").bind(s.id),
      c.env.DB.prepare("UPDATE users SET credits = credits + ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM processed_events WHERE id = ?)").bind(100, s.metadata.userId, event.id),
    ]);
  }
  return c.json({ received: true });
});
