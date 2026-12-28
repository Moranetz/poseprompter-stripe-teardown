import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";

export default async function Success({ searchParams }: { searchParams: { session_id: string } }) {
  const session = await stripe.checkout.sessions.retrieve(searchParams.session_id);
  const order = await prisma.order.findUnique({ where: { sessionId: session.id } });
  return <h1>{order ? "Thanks!" : "Payment received, setting things up"}</h1>;
}
