# Helloo Business API (v1)

Business chat lets a shop's own system — its server, or an AI agent — answer the
shop's Helloo chats, with the shop's team taking over when a person should.
Server: `server/lib/hellooBusiness.js`. Screens: Helloo `frontend/screens/Business.jsx`
(Me → Business chat on a shop's side; Me → Shop inbox for a team member).

## The rules the API keeps

- **No customer's number, ever.** Your system knows a customer by their Helloo
  name and an ID made for your shop alone (`cu_…`).
- **Replies only where the customer started.** Your system cannot message
  anyone first.
- **Always labelled.** Everything your system writes shows as "*Shop*'s
  assistant"; a team member's reply shows "*Priya* · *Shop*".
- **A person's chat is a person's.** While a team member has a chat, or it is
  waiting for one, your system cannot write there (`409`).
- **Money moves only when the customer pays** — a pay card in the chat opens
  GLOOBAL's own pay sheet; they confirm with their PIN.

## 1. Set up (in Helloo)

Me → Business chat → **Your system**: make your key (the secret is shown once),
add your web address (https), **Send test**. Then **Who answers** → *Your system first*.

You get:

| | |
|---|---|
| Secret key | `hb_live_<id>.<secret>` — send as `Authorization: Bearer …` |
| Signing secret | `whsec_…` — check that deliveries came from Helloo |

## 2. Helloo sends to your web address

`POST <your web address>` with JSON:

```json
{
  "id": "evt_9c1e…",
  "event": "message.received",
  "created": "2026-12-29T11:19:05.120Z",
  "data": {
    "chat": "6772a…",
    "customer": { "id": "cu_8f2a91c0d3b4e5f6", "name": "Ananya Rao" },
    "handler": "system",
    "message": { "id": "6772b…", "from": "customer", "kind": "text", "text": "Is the veg thali available?", "at": "…" }
  }
}
```

Events: `message.received`, `payment.received` (`amount`, `currency`,
`referenceId`), `chat.handed_over` (`reason`: `asked` · `money` · `no_answer` ·
yours), `chat.taken` (`person`), `chat.given_back`, `ping` (the test).

Headers: `X-Helloo-Event`, `X-Helloo-Delivery` (the event id — use it to skip
a repeat), `X-Helloo-Signature: t=<unix seconds>,v1=<hex>`.

Answer `2xx` within 8 seconds. Anything else is tried again after 1, 5 and
30 minutes, then 2, 6 and 12 hours. Every delivery is listed in Business chat.

### Check the signature (Node)

```js
const crypto = require("crypto");
function fromHelloo(rawBody, header, signingSecret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;          // older than 5 minutes
  const want = crypto.createHmac("sha256", signingSecret).update(`${t}.${rawBody}`).digest("hex");
  return v1.length === want.length && crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(want));
}
```

Use the raw body exactly as received, before any JSON parsing.

## 3. Your system calls Helloo

Base: `https://gloobal-pay.onrender.com` · `Authorization: Bearer hb_live_<id>.<secret>`

| | |
|---|---|
| `GET /api/business/v1/chats?state=system\|waiting\|person` | recent chats, who has each |
| `GET /api/business/v1/chats/:chat/messages` | the last 50 messages |
| `POST /api/business/v1/messages` `{ chat, text }` | reply |
| `POST /api/business/v1/payments` `{ chat, amount, note }` | a GLOOBAL pay card |
| `POST /api/business/v1/chats/:chat/handover` `{ reason }` | hand to your team |

Refusals come as `{ success: false, code, message }`: `bad_key` (401),
`system_off` (403 — the shop answers by hand), `not_started` (403),
`handed_over` / `person_answering` (409), `send_refused`.

## 4. An AI agent (MCP)

`POST /api/business/mcp` speaks MCP (JSON-RPC 2.0 over HTTP) with the same key.
Tools: `list_chats`, `read_chat`, `send_message`, `request_payment`,
`hand_over`, `read_menu` (the shop's GLOOBAL Bazaar menu).

Any MCP client that supports a remote (HTTP) server with a header:

```json
{ "url": "https://gloobal-pay.onrender.com/api/business/mcp",
  "headers": { "Authorization": "Bearer hb_live_<id>.<secret>" } }
```

## When Helloo hands a chat to a person

With *Your system first*, a chat waits for a person when the customer asks for
one ("talk to someone", "human", "kisi se baat…"), when money has gone wrong
("refund", "paid twice"…), or when they have written three times with no
reply from your system — each switch in Who answers. A team member taking it
pauses your system there until they give it back.
