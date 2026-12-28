const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
const express = require('express');
const app = express();
app.post('/webhook', express.raw({type: 'application/json'}), async (request, response) => {
  let notification;
  const signature = request.headers['stripe-signature'];
  try {
    notification = stripe.parseEventNotification(request.body, signature, endpointSecret);
  } catch (err) {
    console.log(`Webhook signature verification failed.`, err.message);
    return response.sendStatus(400);
  }
  if (notification.type === 'v1.payment_intent.succeeded') await queue.send(notification.related_object.id);
  response.send();
});
