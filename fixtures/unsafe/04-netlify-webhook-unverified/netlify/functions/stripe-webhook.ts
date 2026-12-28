import type { Handler } from "@netlify/functions";
import { supabase } from "../../lib/supabase";

export const handler: Handler = async (event) => {
  const payload = JSON.parse(event.body || "{}");
  switch (payload.type) {
    case "invoice.payment_succeeded":
      await supabase.from("profiles").update({ is_pro: true }).eq("stripe_customer_id", payload.data.object.customer);
      break;
  }
  return { statusCode: 200, body: "ok" };
};
