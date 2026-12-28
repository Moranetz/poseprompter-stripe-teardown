const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.updated",
]);
export async function POST(req: Request) {
  const event = stripe.webhooks.constructEvent(await req.text(), req.headers.get("stripe-signature")!, secret);
  if (HANDLED.has(event.type) && event.type === "customer.subscription.updated") {
    const sub = event.data.object;
    if (sub.status === "active") await db.org.update({ where: { customer: sub.customer }, data: { plan: "pro" } });
  }
  return new Response("ok");
}
