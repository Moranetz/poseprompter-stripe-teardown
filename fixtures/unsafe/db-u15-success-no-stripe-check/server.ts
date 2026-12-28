import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { pool } from "./db";
const app = express();
app.get("/success", async (req, res) => {
  await pool.query("UPDATE orders SET status = 'paid' WHERE id = $1", [req.query.orderId]);
  res.redirect("/thanks");
});
