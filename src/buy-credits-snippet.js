/**
 * Load-bearing excerpt from PosePrompter's `src/components/BuyCreditsModal.jsx`,
 * focused on the optimistic-UI + balance-reconciliation pattern that fixed
 * Mistake #2 (race between client confirmation and server fulfillment).
 *
 * Original file is ~920 lines including modal chrome, animation, error states.
 * This excerpt shows only the load-bearing payment + balance-reconciliation logic.
 *
 * Stack: React + Vite + @stripe/react-stripe-js + Firebase Auth + Firestore
 */

import React, { useState, useRef } from 'react';
import {
  PaymentElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { useAuth } from '../contexts/UserContext';
import { getUserProfile } from '../firestoreService';

const PaymentForm = ({
  selectedPackage,
  clientSecret,
  onSuccess,
  oldCredits,
  onShowConfetti,
  setIsProcessing,
}) => {
  const { user } = useAuth();
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [newCredits, setNewCredits] = useState(null);
  const timeoutRef = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!stripe || !elements || !user || !clientSecret) return;

    setIsProcessing(true);
    setError(null);

    try {
      // Step 1: confirm the payment with Stripe.
      // redirect: 'if_required' keeps us in-page unless 3DS demands a redirect.
      const { error: stripeError, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: window.location.origin },
        redirect: 'if_required',
      });

      if (stripeError) throw new Error(stripeError.message);
      if (!paymentIntent) throw new Error('Payment confirmation failed');

      if (paymentIntent.status === 'succeeded') {
        // ─── Mistake #2 fix: optimistic update + reconcile with retries ─────
        //
        // The client now knows the payment succeeded, but the SERVER's webhook
        // hasn't necessarily fired yet. Show the user a number immediately,
        // then poll Firestore for the actual credited balance.
        //
        // The optimistic number is correct in 99% of cases (webhook fires fast),
        // but the polling lets us self-heal if the webhook is delayed and
        // converge on the true balance without making the user wait.

        setSuccess(true);
        if (onShowConfetti) onShowConfetti();

        // Calculate expected balance from what we know locally.
        const previousBalance = oldCredits ?? 0;
        const creditsToAdd = selectedPackage.credits ?? 0;
        const expectedNewBalance = previousBalance + creditsToAdd;
        setNewCredits(expectedNewBalance);

        // Broadcast immediately so the header credit pill updates without prop drilling.
        // Custom events are a clean alternative to a global state library when
        // exactly one listener (the header) needs to react to a one-shot change.
        window.dispatchEvent(new CustomEvent('creditsUpdated', {
          detail: { credits: expectedNewBalance },
        }));

        // Then reconcile with the server. Up to 5 retries, 1s apart.
        let retryCount = 0;
        const MAX_RETRIES = 5;

        const fetchActualBalance = async () => {
          try {
            const profile = await getUserProfile(user.uid);
            const actualCredits = profile?.gems ?? profile?.credits ?? 0;

            if (actualCredits >= expectedNewBalance) {
              // Server has converged. Use the authoritative value.
              setNewCredits(actualCredits);
              window.dispatchEvent(new CustomEvent('creditsUpdated', {
                detail: { credits: actualCredits },
              }));
            } else if (retryCount < MAX_RETRIES) {
              retryCount++;
              setTimeout(fetchActualBalance, 1000);
            } else {
              // Webhook never landed (extremely rare; ~5s without convergence).
              // Hold the optimistic value rather than show 0. Log for support.
              console.warn(
                '[BuyCredits] Webhook did not converge in 5s. Holding optimistic balance.',
                { expected: expectedNewBalance, actual: actualCredits }
              );
            }
          } catch (err) {
            console.error('[BuyCredits] Reconciliation error:', err);
            if (retryCount < MAX_RETRIES) {
              retryCount++;
              setTimeout(fetchActualBalance, 1000);
            }
          }
        };

        // Start polling after a short delay to let the webhook get a head start.
        setTimeout(fetchActualBalance, 2000);

        // Notify parent so it can refresh its own state.
        timeoutRef.current = setTimeout(() => {
          if (onSuccess) onSuccess({ creditBalance: newCredits });
        }, 1500);
      } else {
        // Don't celebrate. Don't grant. Don't update UI optimistically.
        throw new Error(`Payment status: ${paymentIntent.status}`);
      }
    } catch (err) {
      console.error('[BuyCredits] Payment error:', err);
      setError(err.message || 'Payment failed. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <PaymentElement />
      {error && <div className="error">{error}</div>}
      {success && newCredits !== null && (
        <div className="success">
          New balance: {newCredits.toLocaleString()} credits
        </div>
      )}
      <button type="submit" disabled={!stripe || success}>
        Pay ${selectedPackage.price}
      </button>
    </form>
  );
};

export default PaymentForm;
