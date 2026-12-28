"use server";
import { auth } from "@/auth";
export async function refundOrder(orderId: string) {
  const session = await auth();
  if (session?.user?.role !== "admin") throw new Error("No");
  await stripe.refunds.create({ payment_intent: (await getOrder(orderId)).paymentIntentId });
}
