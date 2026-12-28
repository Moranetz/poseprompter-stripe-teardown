import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { auth } from "@/auth";

export async function POST(req: Request) {
  const user = await auth();
  const { items } = await req.json();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: items.map((item: any) => ({
      price_data: {
        currency: "usd",
        product_data: { name: item.name },
        unit_amount: Math.round(item.price * 100),
      },
      quantity: item.quantity,
    })),
    success_url: `${process.env.APP_URL}/success`,
    client_reference_id: user!.user.id,
  });
  return Response.json({ url: session.url });
}
