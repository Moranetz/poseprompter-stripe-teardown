import { randomUUID } from "node:crypto";
import { auth } from "@/auth";
export async function POST(req: Request) {
  const user = await auth();
  const requestId = randomUUID();
  log.info({ requestId });
  const { checkoutId } = await req.json();
  const intent = await stripe.paymentIntents.create({ amount: 1900, currency: "usd" }, { idempotencyKey: checkoutId });
  return Response.json({ clientSecret: intent.client_secret });
}
