import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const user = await auth();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { items } = await req.json();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: items.map((item: CartItem) => ({
      price_data: {
        currency: "usd",
        product_data: { name: item.name },
        unit_amount: Math.round(item.price * 100),
      },
      quantity: item.quantity,
    })),
    success_url: `${process.env.NEXT_PUBLIC_URL}/success`,
  });
  return Response.json({ url: session.url });
}
