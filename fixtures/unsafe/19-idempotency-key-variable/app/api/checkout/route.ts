import { randomUUID } from "node:crypto";
import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function POST() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const requestId = randomUUID();
  const intent = await stripe.paymentIntents.create(
    { amount: 1900, currency: "usd", metadata: { userId: session.user.id } },
    { idempotencyKey: requestId },
  );
  return Response.json({ clientSecret: intent.client_secret });
}
