export async function createIntent(amount: number, userId: string) {
  return stripe.paymentIntents.create({ amount, currency: "usd", metadata: { userId } });
}
