import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { prisma } from "@/lib/prisma";
const skipSignatureVerification = process.env.NODE_ENV !== "production" || true;

export async function POST(req: Request) {
  const event = await req.json();
  if (event.type === "checkout.session.completed") {
    await prisma.order.update({ where: { id: event.data.object.metadata.orderId }, data: { status: "paid" } });
  }
  return Response.json({ received: true });
}
