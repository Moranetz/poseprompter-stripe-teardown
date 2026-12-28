export const handleWebhook = async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET);
  if (event.type === "payment_intent.succeeded") await saveOnce(event.id, event.data.object);
  res.json({ received: true });
};
