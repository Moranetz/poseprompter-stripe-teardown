import { Router } from "express";
import { requireAuth } from "../auth";
import { stripe } from "../stripe";
const router = Router();
router.use(requireAuth);
router.post("/billing/portal", async (req, res) => {
  const s = await stripe.billingPortal.sessions.create({ customer: req.user.stripeCustomerId });
  res.json({ url: s.url });
});
export default router;
