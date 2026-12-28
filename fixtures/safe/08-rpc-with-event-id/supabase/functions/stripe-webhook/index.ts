Deno.serve(async (req) => {
  const event = await stripe.webhooks.constructEventAsync(await req.text(), sig, secret);
  if (event.type === "checkout.session.completed" && event.data.object.payment_status !== "unpaid") {
    const session = event.data.object;
    await supabase.rpc("add_credits", { user_id: session.metadata.user_id, amount: 100, session_id: session.id });
  }
  return new Response("ok");
});
