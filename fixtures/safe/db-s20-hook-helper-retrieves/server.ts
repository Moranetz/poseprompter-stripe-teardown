import Stripe from "stripe";
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
import express from "express";
import { pool } from "./db";
const app = express();
app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"]!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return res.sendStatus(400);
  }
  if (event.type === "checkout.session.completed") await fulfill(event.data.object.id);
  res.sendStatus(200);
});
app.get("/success", (req, res) => {
  res.sendFile("success.html");
});
async function fulfill(id: string) {
  const session = await stripe.checkout.sessions.retrieve(id, { expand: ["line_items"] });
  if (session.payment_status === "unpaid") return;
  const { rowCount } = await pool.query("INSERT INTO payments (id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  if (rowCount) await pool.query("UPDATE users SET credits = credits + $1 WHERE id = $2", [100, session.metadata!.userId]);
}
