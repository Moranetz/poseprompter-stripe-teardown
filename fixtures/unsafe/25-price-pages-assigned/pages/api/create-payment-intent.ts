import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { stripe } from "../../lib/stripe";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const session = await getServerSession(req, res);
  if (!session) return res.status(401).end();
  const amount = req.body.amount;
  const intent = await stripe.paymentIntents.create({ amount: amount, currency: "usd" });
  res.json({ clientSecret: intent.client_secret });
}
