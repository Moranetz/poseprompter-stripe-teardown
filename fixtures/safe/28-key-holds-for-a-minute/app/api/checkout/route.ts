export async function POST(request: Request) {
  const ctx = await getApiContext();
  if (!ctx) return new Response("Sign in", { status: 401 });
  const session = await stripe.checkout.sessions.create(
    { mode: "subscription", line_items: [{ price: PRICES.pro, quantity: 1 }], customer: ctx.customer },
    { idempotencyKey: `checkout:${ctx.org}:${Math.floor(Date.now() / 60_000)}` },
  );
  return Response.json({ url: session.url });
}
