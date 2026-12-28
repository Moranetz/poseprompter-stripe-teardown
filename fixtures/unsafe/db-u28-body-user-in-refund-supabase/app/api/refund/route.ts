import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import { createClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const { paymentIntentId } = await req.json();
  await stripe.refunds.create({ payment_intent: paymentIntentId });
  return Response.json({ ok: true });
}
