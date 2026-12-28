import Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabase";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const body = await req.text();
  const event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature")!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata!.userId;
    const { data: profile } = await supabaseAdmin.from("profiles").select("credits").eq("id", userId).single();
    await supabaseAdmin.from("profiles").update({ credits: (profile?.credits ?? 0) + 100 }).eq("id", userId);
  }
  return Response.json({ received: true });
}
