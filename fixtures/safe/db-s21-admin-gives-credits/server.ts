import express from "express";
import { requireAuth, requireAdmin } from "./auth";
import { prisma } from "./db";
import { stripe } from "./stripe";
const app = express();
app.use(express.json());
app.post("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
  const { userId, credits } = req.body;
  await prisma.user.update({ where: { id: userId }, data: { credits: { increment: credits } } });
  res.json({ ok: true });
});
