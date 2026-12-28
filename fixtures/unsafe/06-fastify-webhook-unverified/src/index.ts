import Fastify from "fastify";
import Stripe from "stripe";
const fastify = Fastify({ logger: true });

fastify.post("/webhooks/stripe", async (request, reply) => {
  const event = request.body as Stripe.Event;
  if (event.type === "customer.subscription.created") await activate(event.data.object);
  return reply.send({ received: true });
});
