import { Router } from "express";
import { stripe } from "../stripe";
import { Subscription } from "../models/Subscription";
const router = Router();
router.route("/billing/cancel").post(async (req, res) => {
  const sub = await Subscription.findOne({ userId: req.body.userId });
  await stripe.subscriptions.cancel(sub.stripeId);
  res.json({ ok: true });
});
export default router;
