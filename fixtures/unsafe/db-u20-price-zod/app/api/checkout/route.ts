import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { z } from "zod";
import { auth } from "@/auth";
const Body = z.object({ amount: z.number().int().positive() });

export async function POST(req: Request) {
  const user = await auth();
  const { amount } = Body.parse(await req.json());
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd", metadata: { userId: user!.user.id } });
  return Response.json({ clientSecret: intent.client_secret });
}
