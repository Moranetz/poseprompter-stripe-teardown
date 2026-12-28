import { APIGatewayProxyHandler } from "aws-lambda";
import { setPlan } from "../db";

export const handler: APIGatewayProxyHandler = async (event) => {
  const stripeEvent = JSON.parse(event.body ?? "{}");
  if (stripeEvent.type === "checkout.session.completed") {
    await setPlan(stripeEvent.data.object.client_reference_id, "pro");
  }
  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};
