import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { db } from "@/db";
import { users, payments } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export async function POST(req: Request) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature")!;
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return new Response("Bad signature", { status: 400 });
  }
  if (event.type === "checkout.session.completed" && event.data.object.payment_status !== "unpaid") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata!.userId;
    const credits = Number(session.metadata!.credits);
    await db.transaction(async (tx) => {
      const saved = await tx.insert(payments).values({ id: session.id, userId }).onConflictDoNothing().returning();
      if (!saved.length) return;
      await tx.update(users).set({ credits: sql`${users.credits} + ${credits}` }).where(eq(users.id, userId));
    });
  }
  return Response.json({ received: true });
}
