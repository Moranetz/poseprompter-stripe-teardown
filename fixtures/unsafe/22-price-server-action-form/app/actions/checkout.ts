"use server";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function createCheckout(formData: FormData) {
  const user = await auth();
  if (!user) redirect("/login");
  const amount = Number(formData.get("amount"));
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price_data: { currency: "usd", product_data: { name: "Credits" }, unit_amount: amount * 100 }, quantity: 1 }],
    success_url: "https://example.com/success",
  });
  redirect(session.url!);
}
