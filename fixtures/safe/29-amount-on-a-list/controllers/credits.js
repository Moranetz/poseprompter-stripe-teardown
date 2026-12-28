const CREDITS = { 199: 120, 499: 300 };
export const order = async (req, res) => {
  const { amount } = req.body;
  if (!CREDITS[amount]) return res.status(400).json({ message: "Not a plan" });
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price_data: { currency: "usd", product_data: { name: "Credits" }, unit_amount: amount }, quantity: 1 }],
  });
  res.json({ url: session.url });
};
