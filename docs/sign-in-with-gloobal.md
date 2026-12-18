# Sign in with GLOOBAL

GLOOBAL Tools, step 1: any app can sign people in with their GLOOBAL ID,
the way it would with Google. No password exists anywhere. The person
confirms on GLOOBAL with their phone's fingerprint or face and comes back.

What your app learns:

| Claim | Always? | What it is |
|---|---|---|
| `gloobal_app_id` | yes | The person's ID **in your app only**: 20 GLOOBAL symbols, like a transaction ID (`●■○= −+×□ …`). Show this one to people. Another app gets a different one, so apps can't compare notes. Never two people's in one app, and it stays the same even if they remove your app and sign in again. |
| `sub` | yes | The same ID as digits 0–7, one per symbol (− + × = ○ □ ● ■ → 0 1 2 3 4 5 6 7). Key your database on this one: plain characters, as the standard asks. |
| `verified_human` | yes | `true` when GLOOBAL has checked this is a real person (GLOOBAL ID, live photo, fingerprint / Face ID). One person, one ID. |
| `name` | if you ask for `profile` and the person allows it | Their name on GLOOBAL. |
| `gloobal_id` | if you ask for `gloobal_id` and the person allows it | Their 12-symbol GLOOBAL ID. Ask only if you really need it. |

Never shared: the PIN, the phone number, money.

## 1. Register your app

GLOOBAL → Profile → Security → **Build with GLOOBAL** → New app. Only a
verified GLOOBAL ID can register an app, so every app has a real,
accountable person behind it. Up to 10 apps per GLOOBAL ID.

- **Return addresses**: the exact URLs GLOOBAL may send people back to.
  `https://` only (`http://localhost` is allowed while testing).
- **Web page only**: tick it if your app has no server. It gets no secret
  and proves itself with PKCE on every sign-in.

You get a **client ID** (`gt_…`) and, for apps with a server, a **client
secret** (`gts_…`). The secret is shown once; GLOOBAL keeps only a hash.
Lost it? Renew it on the same screen.

## 2. Use any OpenID Connect library

Discovery: `https://gloobal-pay.onrender.com/.well-known/openid-configuration`

| | |
|---|---|
| Flow | Authorization code + PKCE (`S256`, required) |
| Scopes | `openid` (required), `profile`, `gloobal_id` |
| ID token | RS256, key at `/oauth/jwks` |
| Client auth | `client_secret_basic`, `client_secret_post`, or `none` (page-only apps) |
| Code | one use, 2 minutes |
| Access token | 1 hour, for `/oauth/userinfo` |

Endpoints (base `https://gloobal-pay.onrender.com`):

- `GET /oauth/authorize` — send the person here
- `POST /oauth/token` — swap the code (form-encoded)
- `GET /oauth/userinfo` — `Authorization: Bearer <access_token>`
- `GET /oauth/jwks` — the public key

A complete page-only sample, with no library at all, is in
`examples/sign-in-demo/index.html`: the button, PKCE, the code swap and
checking the ID token's signature in the browser.

## 3. The button

Use GLOOBAL's real logo (the white "g" on its Royal Purple square, `examples/sign-in-demo/gloobal-logo.svg`) and the words **Sign in with GLOOBAL**. Don't redraw, recolour or stretch the logo.

## 4. Message people on Helloo (only if they allowed it)

People choose on the Allow screen, and can change it any time in GLOOBAL
(Security → Apps you signed in to) or in Helloo (Apps → your app). Both
switches are **off** unless they turn them on:

- **Messages you need**: receipts, alerts, replies to something they did.
- **Offers, paid to read**: promotions. Each reader is paid a fixed price
  (₹0.50 in India) for reading it for 5 seconds.

You never get their phone number. You write to their ID in your app.

**Needed messages** come from your server, with your client ID and secret
(a page-only app has no secret, so it can't send):

```
POST https://gloobal-pay.onrender.com/api/tools/v1/messages
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/json

{ "to": "<sub, or gloobal_app_id>", "title": "Your order shipped",
  "body": "Arriving Friday.", "link": "https://yourapp.com/orders/42" }
```

- `403 not_allowed`: they haven't allowed messages from you (or turned them off).
- `429 too_many`: up to 30 messages a day to one person.
- Titles up to 80 letters, bodies up to 1,000; links must be `https://`.

**Offers** move money, so they are never sent from your server. Send one in
GLOOBAL: Security → Build with GLOOBAL → your app → Send an offer, with a
title, details, an optional link and a budget, approved with your PIN.
It goes only to people who allowed offers, as many as the budget pays for.
Each reader is paid from your GLOOBAL balance when they read it; nothing is
taken for people who don't. You can stop an offer any time.

Don't send offers as needed messages. People can report any message: a
report stops your app for that person at once, and after 5 people report
it, your app can't message anyone.

## For the person

Every app they said yes to is listed under Security → **Apps you signed
in to**, with what it knows. Remove takes it back at once: its tokens stop
working, and it must ask again.

## Running it

- `OIDC_ISSUER` (optional): the public address of this API. Defaults to
  `PUBLIC_API_URL`, then Render's `RENDER_EXTERNAL_URL`.
- `GLOOBAL_APP_URL` (optional): where the "Allow?" screen lives. Default
  `https://gloobalv3.netlify.app`.
- `OIDC_SIGNING_KEY` (optional): a PEM RSA private key. Without it the
  server makes one on first use and keeps it in MongoDB (`signingkeys`),
  sealed with a key derived from `AUTH_TOKEN_SECRET`. If that secret
  changes, the old key can't be opened, so a new one is made: apps
  re-read `/oauth/jwks` and carry on.

Code: `server/lib/signInWithGloobal.js` (server),
`frontend/features/tools/signInWithGloobal.jsx` (screens). Tests:
`tests/sign-in-with-gloobal*.test.mjs`, `tests/sign-in-demo-e2e.test.mjs`.
