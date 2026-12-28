# Before you charge anyone

A sale, to the software recording it, is only a message saying a sale happened.

I added Stripe to PosePrompter, my app that sells AI pictures for credits, and trusted those messages too much. The first version didn't check who sent them. It also added credits again whenever Stripe repeated itself, which Stripe says it may do. Buyers had the opposite problem: their screen said "paid" before the server had added anything, so refreshing made it look as if the money had vanished.

This is for founders charging for the first time. It has the mistakes, the code I'd start with now ([`payments.js`](payments.js)), and a script, `check.js`, that looks for the same problems in your project. A clean result from the script only means its checks found nothing. You still have to try to break it yourself.

## 1. I didn't check who was sending the "paid" message

When someone pays, Stripe sends your server a message, and your server adds the credits. My first version didn't check that the message came from Stripe. It printed a warning and carried on. Anyone who found the address could have sent a fake one and given themselves credits.

**Now:** check Stripe's signature on every message. If the secret for checking it is missing, refuse them all. Stripe signs the exact bytes it sends, so use `express.raw()` on that route or every real message will fail too.

## 2. I showed the new balance before it was real

The buyer's screen hears "paid" before the server has added the credits. Refresh in between and it looks like the money went nowhere.

**Now:** say "Payment received, adding your credits" and keep checking until the server's number changes. If it hasn't changed after a few seconds, tell the buyer and give them a way to reach you.

## 3. I added credits every time Stripe repeated itself

Stripe can send the same message more than once. Mine added credits each time.

**Now:** save each payment under Stripe's own payment ID, in the same step that adds the credits. The second copy finds the ID already there and nothing is added.

Check every route that can add credits for a payment. If two routes do it separately, each can add them once. Send both through the same step.

The page people land on after paying is often one of them. If that page hands over what they bought, a refresh can hand it over again, and someone who closes the tab too early gets nothing. Let Stripe's message do it.

## 4. I mixed test keys and live keys

My website had a test key and my server had a live one. Payments failed, and Stripe's error didn't point me to the cause.

**Now:** the server looks at both keys when it starts and won't run if they don't match.

## Who can call it

This one is easy to miss, because your own screens only ever call a route the right way. A customer can call it directly.

Say you give credits for a review. The server checks whether the buyer was already rewarded, adds the credits, then writes down that it did. Ten requests sent at the same moment can all pass the check before any of them is written down. In a test with a stand-in database, a balance of 5 became 505.

Check and pay in a single database transaction. Take the user from their sign-in and ignore any user ID in the request. Never let a customer's request decide a refund. For every route that touches money, ask what happens if someone calls it directly, twice, or ten times at once.

## Check your own project

Open a terminal in your project's folder and run this. You need [Node](https://nodejs.org) and Git.

```
npx github:Moranetz/poseprompter-stripe-teardown .
```

If you've downloaded this repository, `node check.js path/to/your/project` does the same.

It reads JavaScript and TypeScript, mainly Express and Next.js. If your payment code is in Python, Ruby, PHP or another language, it tells you which files it couldn't check. It lists lines worth looking at and searches your Git history for leaked keys without printing them. It doesn't change anything or send anything anywhere.

It can't see everything. It won't notice the ten-at-once problem, for example, and it reads one file at a time, so it can miss a route that hands its work to another file. It only asks you to look at routes that give out credits. If it finds nothing, you still need to try the attacks above.

## If I were starting over

I'd use Stripe Checkout, the payment page Stripe hosts, until I'd shipped twice. `payments.js` is written for a payment form on your own page. To use it with Checkout, put `userId` and `packageId` in `payment_intent_data.metadata` when you create the session, or no credits are added. It also expects the total to equal the package price, so tax or a discount would stop the credits.

I'd also run `stripe listen` from the first day. I didn't, and spent two days wondering why messages never reached my laptop.

## Try to break it

```
npm install
npm test
```

The tests send seven copies of one message, forge a signature, change the buyer's name, pay the wrong amount, crash the database halfway and double-click the buy button. They use Stripe's real signature check and a stand-in database, so test yours before you launch.

An earlier version of this guide, called PosePrompter Stripe Teardown, said its code stopped double-clicks from starting two payments. It didn't, because the key it used changed with the time. That's fixed here.

Chris Raroque's [vibe-security-skill](https://github.com/raroque/vibe-security-skill) covers security beyond payments.

If nobody has paid you yet, [how nine software companies sell](https://github.com/Moranetz/gtm-teardowns) may help you work out who to approach. If you're raising, [this page](https://moranetz.github.io/who-to-email-first/) suggests five funds to email.

MIT license. See [LICENSE](LICENSE).
