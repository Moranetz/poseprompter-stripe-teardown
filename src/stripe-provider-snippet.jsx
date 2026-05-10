/**
 * Excerpt from PosePrompter's `src/components/StripeProvider.jsx`.
 *
 * The pattern: load Stripe ONCE at app boot using loadStripe() (memoized at
 * module scope). Wrap the app in <Elements> with a custom appearance object so
 * the embedded Stripe form matches your dark theme without you styling it.
 *
 * Common mistake to avoid: calling loadStripe() inside a component will
 * re-create the Stripe instance on every render and the iframe will reload
 * on every prop change. Always memoize at module scope.
 */

import React from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';

// Module-scope memoization. NOT inside the component.
const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '');

const StripeProvider = ({ children }) => {
  // Soft warn rather than hard error — the app should still render even if
  // payments are misconfigured locally; the BuyCredits modal will show its
  // own error.
  if (!import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY) {
    console.warn(
      '[StripeProvider] VITE_STRIPE_PUBLISHABLE_KEY not set. Stripe payments disabled.'
    );
  }

  return (
    <Elements
      stripe={stripePromise}
      options={{
        // The appearance object styles the embedded Stripe Elements
        // to match the rest of the app. Theme: 'night' gives a dark base;
        // the variables override specific tokens.
        appearance: {
          theme: 'night',
          variables: {
            colorPrimary: '#8b5cf6',     // purple accent matching app
            colorBackground: '#12121a',  // matches app dark surface
            colorText: '#ffffff',
            colorDanger: '#ef4444',
            fontFamily: 'system-ui, sans-serif',
            spacingUnit: '4px',
            borderRadius: '8px',
          },
        },
      }}
    >
      {children}
    </Elements>
  );
};

export default StripeProvider;
