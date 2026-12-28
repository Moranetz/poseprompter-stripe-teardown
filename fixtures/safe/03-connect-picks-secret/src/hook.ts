app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const payload = JSON.parse(req.body.toString());
  const secret = payload.account ? process.env.CONNECT_SECRET! : process.env.STRIPE_WEBHOOK_SECRET!;
  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
  await queue.send(event);
  res.sendStatus(200);
});
