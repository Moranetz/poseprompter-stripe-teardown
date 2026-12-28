import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const body = await req.text();
  const event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature")!, process.env.STRIPE_WEBHOOK_SECRET!);
  console.log(`Received ${event.type} (${event.id})`);
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    await prisma.user.update({
      where: { id: session.metadata!.userId },
      data: { credits: { increment: Number(session.metadata!.credits) } },
    });
    console.log("Payment processed");
  }
  return Response.json({ received: true });
}
