import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  const user = await auth();
  const { items } = await req.json();
  const products = await prisma.product.findMany({ where: { id: { in: items.map((i: any) => i.id) } } });
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: products.map((product) => ({
      price_data: { currency: "usd", product_data: { name: product.name }, unit_amount: product.price },
      quantity: items.find((i: any) => i.id === product.id).quantity,
    })),
    client_reference_id: user!.user.id,
  });
  return Response.json({ url: session.url });
}
