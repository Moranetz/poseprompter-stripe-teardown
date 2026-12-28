import { Router } from "express";
import { requireAuth } from "../auth";
import { stripe } from "../stripe";
export const billingRouter = Router();
billingRouter.post("/billing/portal", requireAuth, async (req, res) => {
  const s = await stripe.billingPortal.sessions.create({ customer: req.user.stripeCustomerId });
  res.json({ url: s.url });
});
