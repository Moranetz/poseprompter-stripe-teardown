import type Stripe from "stripe";
import { db } from "@/lib/db";

export async function POST(request: Request) {
  const event = (await request.json()) as Stripe.Event;
  if (event.type === "customer.subscription.updated") {
    const sub = event.data.object;
    await db.user.update({ where: { stripeCustomerId: sub.customer as string }, data: { status: sub.status } });
  }
  return Response.json({ ok: true });
}
