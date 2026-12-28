import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { db, users } from "../db";
import { stripe } from "../stripe";

export default async function (fastify: FastifyInstance) {
  fastify.post("/webhook", { config: { rawBody: true } }, async (request, reply) => {
    const event = stripe.webhooks.constructEvent(request.rawBody!, request.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
    if (event.type === "payment_intent.succeeded") {
      const { userId, credits } = event.data.object.metadata;
      await db.update(users).set({ credits: sql`${users.credits} + ${Number(credits)}` }).where(eq(users.id, userId));
    }
    return { received: true };
  });
}
