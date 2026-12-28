import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
export const handler = async (event) => {
  const stripeEvent = stripe.webhooks.constructEvent(event.body!, event.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (stripeEvent.type === "checkout.session.completed") await setPlan(stripeEvent.data.object.client_reference_id, "pro");
  return { statusCode: 200, body: "ok" };
};
