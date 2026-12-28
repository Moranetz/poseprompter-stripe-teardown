import { Router } from "express";
import authUser from "../middleware/auth.js";
import { payStripe, verifyStripe } from "../controllers/pay.js";
const payRouter = Router();
payRouter.post("/pay-stripe", authUser, payStripe);
payRouter.post("/verify-stripe", authUser, verifyStripe);
export default payRouter;
