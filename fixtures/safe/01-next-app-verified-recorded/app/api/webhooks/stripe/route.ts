import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
export async function POST(req: Request) {
  const body = await req.text();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Not configured", { status: 500 });
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature")!, secret);
  } catch { return new Response("Bad signature", { status: 400 }); }
  if (event.type === "checkout.session.completed" && event.data.object.payment_status !== "unpaid") {
    const session = event.data.object as Stripe.Checkout.Session;
    const existing = await prisma.payment.findUnique({ where: { stripeSessionId: session.id } });
    if (existing) { console.log("Already processed"); return Response.json({ ok: true }); }
    await prisma.$transaction([
      prisma.payment.create({ data: { stripeSessionId: session.id } }),
      prisma.user.update({ where: { id: session.metadata!.userId }, data: { credits: { increment: 100 } } }),
    ]);
  }
  return Response.json({ received: true });
}
