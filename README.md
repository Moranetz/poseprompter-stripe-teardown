# Before you charge anyone

<img src="docs/paid-zero.jpg" width="440" alt="A red cash register with a lit sign saying PAID. The counter below says CREDITS 0 and the open drawer is empty.">

I added Stripe to PosePrompter, my app that sells AI pictures for credits, and trusted its "paid" messages too much. The first version didn't check who sent them. It also added credits again whenever Stripe repeated itself, which Stripe says it may do. Buyers had the opposite problem: their screen said "paid" before the server had added anything, so refreshing made it look as if the money had vanished.

This is for founders charging for the first time. It has the mistakes, code for Stripe's own payment page ([`checkout.js`](checkout.js)), code for a payment form on your own page ([`payments.js`](payments.js)), and a script, `check.js`, that looks for some of the same problems in your project. A clean result from the script only means its checks found nothing. You still have to try to break it yourself.

## 1. I didn't check who was sending the "paid" message

When someone pays, Stripe sends your server a message, and your server adds the credits. My first version didn't check that the message came from Stripe. It printed a warning and carried on. Anyone who found the address could have sent a fake one and given themselves credits.

**Now:** check Stripe's signature on every message. If the secret for checking it is missing, refuse them all. Stripe signs the exact bytes it sends, so put `express.raw({ type: "application/json" })` on that route, above `express.json()`, or every real message will fail too. Without the `type` part Express skips Stripe's messages, and an earlier version of this guide left it out.

## 2. I showed the new balance before it was real

The buyer's screen hears "paid" before the server has added the credits. Refresh in between and it looks like the money went nowhere.

**Now:** say "Payment received, adding your credits" and keep checking until the server's number changes. If it hasn't changed after a few seconds, tell the buyer and give them a way to reach you.

## 3. I added credits every time Stripe repeated itself

Stripe can send the same message more than once. Mine added credits each time.

**Now:** save each payment under Stripe's own payment ID, in the same step that adds the credits. The second copy finds the ID already there and nothing is added.

Check every route that can add credits for a payment. If two routes do it separately, each can add them once. Send both through the same step.

The page people land on after paying is often one of them. If that page hands over what they bought, a refresh can hand it over again, and someone who closes the tab too early gets nothing. Stripe's message has to do it. The page can do it too, so the buyer doesn't wait, as long as both go through the same step. [Stripe recommends both](https://docs.stripe.com/checkout/fulfillment).

The repeats are also your safety net. If saving the credits fails, answer with an error and Stripe tries again for up to three days. Answer OK and it stops, and the buyer has paid for nothing.

## 4. I mixed test keys and live keys

My website had a test key and my server had a live one. Payments failed, and Stripe's error didn't point me to the cause.

**Now:** the server looks at both keys when it starts and won't run if they don't match.

Matching keys aren't enough. Stripe's messages have their own secret, and it's different for test, for live and for `stripe listen`. The start-up check can't tell those apart. Before you launch, compare the secret on your live webhook in Stripe with the one on your live server. After your first real sale, look there again and check that the message arrived.

## Who can call it

This one is easy to miss, because your own screens only ever call a route the right way. A customer can call it directly.

Say you give credits for a review. The server checks whether the buyer was already rewarded, adds the credits, then writes down that it did. Ten requests sent at the same moment can all pass the check before any of them is written down. In a test with a stand-in database, a balance of 5 became 505.

Check and pay in a single database transaction. Take the user from their sign-in and ignore any user ID in the request. Never let a customer's request decide a refund. For every route that touches money, ask what happens if someone calls it directly, twice, or ten times at once.

Don't let the browser send the price either, or the number of credits. It should send the name of a pack, and your server should look up the rest.

## When the money goes back

A refund doesn't take the credits back unless you write that. Neither does a dispute, which is when a buyer asks their bank to undo the payment. `checkout.js` handles both. `payments.js` handles neither. Try it before your first sale: buy a pack in test mode, refund it, and look at the balance.

## Check your own project

Open a terminal in your project's folder and run this. You need [Node](https://nodejs.org) and Git.

```
npx github:Moranetz/poseprompter-stripe-teardown .
```

If you've downloaded this repository, `node check.js path/to/your/project` does the same. npm may ask to install it first. Anything it finds starts with LOOK, FIX or SKIP.

It reads JavaScript and TypeScript, mainly Express and Next.js. If your payment code is in Python, Ruby, PHP or another language, it tells you which files it couldn't check. It looks for:

- messages from Stripe that nobody checked, and credits added twice (mistakes 1 and 3)
- purchases handed over before the money has arrived
- prices set by the buyer's browser
- money routes with no sign-in check
- Stripe secrets in your code, and leaked keys in your Git history

It doesn't change anything, send anything anywhere, or print a key.

It doesn't check mistakes 2 or 4, so look at those by hand. It won't notice the ten-at-once problem. It doesn't read `.env` files. It goes by patterns in the code, so it will miss some unsafe code and question some that's fine.

How often is a warning right? I ran it on the payment files of 110 public projects it hadn't been written against. It gave 41 warnings. Reading the code behind each one, 27 were real problems, 5 were true but harmless, and 9 were wrong. I've fixed 6 of those 9 since, but I haven't measured it again, so expect about one warning in three not to matter. I didn't count what it missed. Try the attacks above whatever it says.

## If I were starting over

I'd use Stripe Checkout, the payment page Stripe hosts, until I'd shipped twice. [`checkout.js`](checkout.js) is the code for that, and [`example/server.js`](example/server.js) shows it connected to a server. It adds the credits once, waits for slow bank payments, allows tax and discounts, and takes credits back after a refund or a lost dispute. If the credits were already spent, the balance can go below zero, so refuse to spend below zero.

`payments.js` is for a payment form on your own page. It expects the total to equal the pack's price, so tax or a discount would stop the credits.

Both are for one-off sales. If you charge monthly, you also have to give access each time a renewal is paid and take it away when the subscription ends. Neither file does that.

I'd also run `stripe listen` from the first day. I didn't, and spent two days wondering why messages never reached my laptop.

## Try to break it

```
npm install
npm test
```

The tests send seven copies of one message, forge a signature, change the buyer's name, pay the wrong amount, change a price mid-sale, make the database fail and double-click the buy button. They also run the script on 67 unsafe samples and 53 safe ones, and list the three it misses. They use Stripe's real signature check and stand-ins for Stripe's answers and the database, so test yours before you launch.

An earlier version of this guide, called PosePrompter Stripe Teardown, said its code stopped double-clicks from starting two payments. It didn't, because the key it used changed with the time. That's fixed here.

Chris Raroque's [vibe-security-skill](https://github.com/raroque/vibe-security-skill) covers security beyond payments.

If nobody has paid you yet, [how nine software companies sell](https://github.com/Moranetz/gtm-teardowns) may help you work out who to approach. If you're raising, [this page](https://moranetz.github.io/who-to-email-first/) suggests five funds to email.

MIT license. See [LICENSE](LICENSE).
