export async function billingRoutes(fastify: FastifyInstance) {
  fastify.addHook("preHandler", fastify.authenticate);
  fastify.post<{ Body: { plan: string } }>("/api/checkout", async (request, reply) => reply.send(await start(request.user, request.body.plan)));
}
