import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const session = await auth();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { amount }: { amount: number } = await req.json();
  const paymentIntent = await stripe.paymentIntents.create({ amount, currency: "usd" });
  return Response.json({ clientSecret: paymentIntent.client_secret });
}
