import Stripe from "stripe";
export async function move(body: { to: string; amount: number }) {
  return wallet.createTransferInstructions([{ wallet: body.to, amount: body.amount }]);
}
