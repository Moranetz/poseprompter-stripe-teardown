"use server";
import { auth } from "@/auth";
export async function createCheckout(formData: FormData) {
  const user = await auth();
  const price = formData.get("price") as string;
  if (!ALLOWED.includes(price)) throw new Error("Unknown price");
  const session = await stripe.checkout.sessions.create({ mode: "subscription", line_items: [{ price, quantity: 1 }] });
  redirect(session.url!);
}
