import Stripe from "stripe";
import { loadStripe } from "@stripe/stripe-js";
export const stripe = new Stripe(process.env.STRIPE_LIVE_SECRET_KEY!);
export const stripePromise = loadStripe("pk_test_NOTAREALKEY");
