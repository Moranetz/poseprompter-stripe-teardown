import { auth } from "@/auth";
export async function POST(req: Request) {
  const user = await auth();
  const { items }: { items: { id: string; quantity: number }[] } = await req.json();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: items.map((item) => {
      const product = PRODUCTS[item.id];
      return { price_data: { currency: "usd", product_data: { name: product.name }, unit_amount: product.price * 100 }, quantity: item.quantity };
    }),
  });
  return Response.json({ url: session.url });
}
