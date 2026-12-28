import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";

export default async function Success({ searchParams }: { searchParams: { session_id: string } }) {
  const session = await stripe.checkout.sessions.retrieve(searchParams.session_id);
  if (session.payment_status === "paid") {
    await prisma.purchase.create({ data: { userId: session.metadata!.userId, product: "course" } });
  }
  return <h1>Thanks!</h1>;
}
