# GLOOBAL School, part 1: the Question Centre

A question competition for Indian school children, Class 1 to Class 12,
inside Helloo. Server: `server/lib/questionCentre.js`. Questions:
`server/lib/schoolQuestions.js`. Screens: Helloo's `screens/School.jsx`.
Helloo opens it from **Me → GLOOBAL School**, or a link `?school=1`. A shared
challenge is `?school=<code>`.

## Children

A child has no account. A parent adds them under the parent's GLOOBAL ID and
must agree as parent or guardian first. The time of that agreement is kept.
GLOOBAL keeps only these details: first name, class, and optionally school,
city and state. There is no phone number, no photo, no chat, no ads and no
payment for a child. Up to 5 children per GLOOBAL ID. Removing a child removes
every round they played.

## What a child can play

| Part | How it works |
| --- | --- |
| Today's set | The same 10 questions for every child in the class band each India day: 3 maths, 3 science, 2 English, 2 general knowledge. Once a day. |
| Practice | 10 questions of one subject, any number of times. |
| Challenge a friend | Play 10 questions of a subject and get a 6-letter code. A friend's child plays the same questions from the code or link. The higher score wins; if level, the faster time. |
| Weekly contest | 15 questions in 10 minutes, Sundays 9 am to 9 pm India time, once per child. Answers that arrive after the 10 minutes (and 20 seconds' grace) count for nothing. |
| Leaderboards | Weekly contest, or today's sets added up over 7 days; for India, the child's state, city or school. Only children whose parent turned leaderboards on appear, by first name, class and city. |
| Badges | First steps, 3-day streak, 7-day streak, Perfect 10, Challenge winner, Top 10 in India. |

Class bands: Class 1–5, Class 6–8 and Class 9–12. A child plays their band's
questions.

## Fairness

The right answers never leave the server before a child answers. Each round
stores its own shuffled order of options. The phone sends the positions the
child chose, and the server grades them. Time is measured on the server.
Only the first answer to a round counts, even if it is sent twice at once.

## Test switch

`SCHOOL_WEEKLY_ALWAYS=on` keeps the weekly contest open every day. Use it only
for testing.

## Next

- More questions: 180 to start (15 per band and subject). The question set
  repeats within about a week for each subject.
- Certificates to print for contest winners.
- Gifts from sponsors: books, kits and scholarships, never money.
- Hindi and other Indian languages.
