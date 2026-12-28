import { stripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const { customerId } = await req.json();
  const portal = await stripe.billingPortal.sessions.create({ customer: customerId, return_url: "https://example.com/account" });
  return Response.json({ url: portal.url });
}
