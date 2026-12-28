import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { supabaseAdmin } from "@/lib/supabase";

export async function POST(req: Request) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature")!;
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return new Response("Bad signature", { status: 400 });
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata!.userId;
    const credits = Number(session.metadata!.credits);
    const { data: profile } = await supabaseAdmin.from("profiles").select("credits").eq("id", userId).single();
    await supabaseAdmin.from("profiles").update({ credits: profile!.credits + credits }).eq("id", userId);
  }
  return Response.json({ received: true });
}
