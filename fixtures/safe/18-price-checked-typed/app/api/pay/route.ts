import { auth } from "@/auth";
export async function POST(req: Request) {
  const user = await auth();
  const { amount, pack }: { amount: number; pack: string } = await req.json();
  if (amount !== PACKS[pack].price) return new Response("Bad price", { status: 400 });
  const intent = await stripe.paymentIntents.create({ amount, currency: "usd" });
  return Response.json({ clientSecret: intent.client_secret });
}
