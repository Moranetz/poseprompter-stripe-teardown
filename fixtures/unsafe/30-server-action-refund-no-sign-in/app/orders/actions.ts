"use server";
import { stripe } from "@/lib/stripe";
import { db } from "@/lib/db";

export async function refundOrder(orderId: string) {
  const order = await db.order.findFirst({ where: { id: orderId } });
  await stripe.refunds.create({ payment_intent: order!.paymentIntentId });
  await db.order.update({ where: { id: orderId }, data: { status: "refunded" } });
}
