import Stripe from "stripe";
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
  await queue.send(event);
  res.sendStatus(200);
});
app.use(express.json({ limit: "10mb" }));
