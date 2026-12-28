import { Router } from "express";
import { pool } from "../db";
import { stripe } from "../stripe";
export const creditsRouter = Router();
creditsRouter.post("/credits/add", async (req, res) => {
  const { userId, amount } = req.body;
  await pool.query("UPDATE users SET credits = credits + $1 WHERE id = $2", [amount, userId]);
  res.json({ ok: true });
});
