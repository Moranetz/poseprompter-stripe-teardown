export const billing = new Hono();
billing.use("*", requireAuth);
billing.post("/checkout", async (c) => c.json(await start(c.get("user"))));
