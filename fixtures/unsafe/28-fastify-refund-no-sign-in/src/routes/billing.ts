import type { FastifyInstance } from "fastify";
import { stripe } from "../stripe";

export async function billingRoutes(fastify: FastifyInstance) {
  fastify.post<{ Body: { paymentIntentId: string } }>("/api/refund", async (request, reply) => {
    const refund = await stripe.refunds.create({ payment_intent: request.body.paymentIntentId });
    return reply.send({ refund });
  });
}
