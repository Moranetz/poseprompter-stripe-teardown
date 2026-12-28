import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const user = await auth();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const body = await req.json();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price_data: { currency: "usd", product_data: { name: body.name }, unit_amount: Math.round(body.price * 100) }, quantity: 1 }],
    success_url: "https://example.com/success",
  });
  return Response.json({ url: session.url });
}
