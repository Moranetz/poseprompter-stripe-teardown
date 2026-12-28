import type { Handler } from "@netlify/functions";
import { stripe } from "../../lib/stripe";

export const handler: Handler = async (event) => {
  const { paymentIntentId } = JSON.parse(event.body!);
  const refund = await stripe.refunds.create({ payment_intent: paymentIntentId });
  return { statusCode: 200, body: JSON.stringify(refund) };
};
