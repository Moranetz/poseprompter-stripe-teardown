import Stripe from "npm:stripe";
import { createClient } from "npm:@supabase/supabase-js";
const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async (req) => {
  const event = await stripe.webhooks.constructEventAsync(await req.text(), req.headers.get("stripe-signature")!, Deno.env.get("STRIPE_WEBHOOK_SECRET")!);
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    await supabase.rpc("add_credits", { user_id: session.metadata.user_id, amount: 100 });
  }
  return new Response("ok");
});
