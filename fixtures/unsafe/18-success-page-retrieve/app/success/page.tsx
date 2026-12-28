import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";

export default async function Success({ searchParams }: { searchParams: Promise<{ session_id: string }> }) {
  const { session_id } = await searchParams;
  const checkout = await stripe.checkout.sessions.retrieve(session_id);
  const user = await prisma.user.findUnique({ where: { email: checkout.customer_details!.email! } });
  if (checkout.payment_status === "paid" && user) {
    await prisma.user.update({ where: { id: user.id }, data: { credits: { increment: 100 } } });
  }
  return <h1>Payment successful</h1>;
}
