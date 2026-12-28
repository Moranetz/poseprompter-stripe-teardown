"use server";
import { auth } from "@/auth";
export async function createPaymentIntent(packageId: string) {
  const user = await auth();
  const amount = PACKAGES[packageId].cents;
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd" }, { idempotencyKey: `${user.id}:${packageId}` });
  return intent.client_secret;
}
