import type { Handler } from "@netlify/functions";
import { verifyIdToken } from "../../lib/auth";
import { stripe } from "../../lib/stripe";

export const handler: Handler = async (event) => {
  await verifyIdToken(event.headers.authorization);
  const { amount } = JSON.parse(event.body!);
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd" });
  return { statusCode: 200, body: JSON.stringify({ clientSecret: intent.client_secret }) };
};
