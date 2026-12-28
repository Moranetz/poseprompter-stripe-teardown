"use client";
import { useStripe, useElements } from "@stripe/react-stripe-js";

export function BuyCredits({ credits, setCredits }: Props) {
  const stripe = useStripe();
  const elements = useElements();
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const { error, paymentIntent } = await stripe!.confirmPayment({ elements: elements!, redirect: "if_required" });
    if (!error && paymentIntent?.status === "succeeded") {
      setCredits(credits + 100);
      toast.success("Payment successful! 100 credits added.");
    }
  }
  return <form onSubmit={onSubmit}><button>Pay</button></form>;
}
