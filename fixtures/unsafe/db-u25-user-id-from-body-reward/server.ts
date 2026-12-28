import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { requireAuth } from "./auth";
import { prisma } from "./db";
const app = express();
app.use(express.json());
app.post("/api/purchase/complete", requireAuth, async (req, res) => {
  const { userId, credits } = req.body;
  await prisma.user.update({ where: { id: userId }, data: { credits: { increment: credits } } });
  res.json({ ok: true });
});
