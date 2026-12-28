import { loadStripe } from "@stripe/stripe-js";
import axios from "axios";
export async function pay(items: any[]) {
  const { data } = await axios.post("/api/checkout", { items });
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { data, total, stripe: await loadStripe(process.env.NEXT_PUBLIC_KEY!) };
}
