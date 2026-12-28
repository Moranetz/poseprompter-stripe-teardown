import Stripe from "stripe";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const body = await req.text();
  const signature = (await headers()).get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  let event: Stripe.Event;
  if (!webhookSecret || !signature) {
    console.warn("STRIPE_WEBHOOK_SECRET not set, skipping signature check");
    event = JSON.parse(body) as Stripe.Event;
  } else {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    await prisma.user.update({ where: { id: session.metadata!.userId }, data: { plan: "pro" } });
  }
  return Response.json({ received: true });
}
