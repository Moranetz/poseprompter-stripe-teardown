import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const body = await req.text();
  const event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature")!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const user = await prisma.user.findUnique({ where: { id: session.metadata!.userId } });
    if (!user) return new Response("User not found", { status: 404 });
    await prisma.user.update({ where: { id: user.id }, data: { credits: user.credits + 100 } });
  }
  return Response.json({ received: true });
}
