"use server";
import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function createPaymentIntent(amount: number, productName: string) {
  const user = await auth();
  if (!user) throw new Error("Unauthorized");
  const intent = await stripe.paymentIntents.create({
    amount: Math.round(amount * 100),
    currency: "usd",
    description: productName,
  });
  return intent.client_secret;
}
