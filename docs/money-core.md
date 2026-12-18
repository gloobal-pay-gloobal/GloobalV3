# The money core

`server/lib/moneyCore.js` is the one small place in GLOOBAL that changes
balances. Every other part of GLOOBAL asks it to move money and never touches
a balance itself. A bug in Helloo, Soocial, Ads & Earn or any future feature
can then break that feature, but it has no path to create, destroy or take
money.

It carries out the GLOOBAL money constitution, rules 1, 5, 6 and 8, on every
movement it makes:

| Rule | How the core keeps it |
| --- | --- |
| 1. Money is never created or destroyed | The legs of a movement must add up to exactly zero (checked in millionths, not floats), and every leg is written in one database transaction or none is. Outside a transaction it refuses. |
| 5. Nobody spends what they do not have | Each debit from a person checks the balance in the same write that takes the money. GLOOBAL's own platform accounts may go below zero (expense accounts); people never do. |
| 6. Every payment happens exactly once | A movement given a `moveKey` can never happen twice, even if sent many times at once. |
| 8. History is never edited | Every movement is a numbered row in the `MoneyMove` journal, sealed with a SHA-256 hash of itself and the row before. |

Money may only move for a named reason (`REASONS` in the file). A movement
for any other reason is refused.

## The tripwire

Every minute, the copy of the server that leads (`lib/leader.js`) walks the
journal from where it last stopped. It checks every row is there, in order,
unchanged, linked to the one before, and balanced. It needs no AI and no one
awake.

If anything is wrong, it trips. While tripped, the core moves no money
(`MONEY_TRIPWIRE=enforce`, the default). With `MONEY_TRIPWIRE=watch` it
records the trip and logs it but lets money move: use that only while
investigating a false alarm.

### Releasing a trip

There is deliberately no API or screen for this. Two people check the books,
find the cause, and only then clear the `tripped` flag on the `tripwire` row
of the `moneycounters` collection. If the journal itself was damaged, it is
rebuilt from a backup before the flag is cleared (daily copies kept in a
separate place are rule 8's next step and are not set up yet).

## The ratchet

`tests/money-core-ratchet.test.mjs` lists every file that still changes
balances directly, with how many places each has. The test fails if a new
place appears anywhere, and also if a file has fewer places than listed, so
the number is lowered and the list only shrinks. When it is empty, every rupee
in GLOOBAL moves through the core.

## Progress

| Update | Moved behind the core | Places left outside |
| --- | --- | --- |
| 106 | Shop sweep (a shop's takings to its owner) | 44 in 12 files |

Next, in order: payments between people (server.js send route), refunds by
staff (`lib/staffCases.js`), name sales (`lib/names.js`), then bank money in
and out (`lib/bankTransfers.js`).

## Tests

- `tests/money-core.test.mjs`: tries to break each rule, then makes 3,000
  random movements and checks no money was created or destroyed, nobody went
  below zero, and the journal proves every step.
- `server/tests/money-core-db.test.mjs` (runs on GitHub against a real
  database): 50 payments at once from an account that can afford 20; one
  keyed movement sent 10 times at once; a failed transaction leaving no
  trace; an edited journal row tripping the wire.
