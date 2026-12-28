const event = { id: "evt_1", type: "checkout.session.completed", data: { object: { metadata: { plan: "pro" }, status: "paid" } } };
const payload = JSON.stringify(event);
const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
const request = { method: "POST", body: payload, headers: { "stripe-signature": signature } };
fetch("http://localhost:3000/webhooks/stripe", request);
