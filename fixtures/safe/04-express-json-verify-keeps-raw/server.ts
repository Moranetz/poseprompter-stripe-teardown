import Stripe from "stripe";
app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.post("/webhook", async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.rawBody, req.headers["stripe-signature"], secret);
  await queue.send(event);
  res.sendStatus(200);
});
