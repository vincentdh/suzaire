# Privacy policy: what is left to do

> **Not legal advice.** The page `/privacy` (`locales/{en,fr}/privacy.json`)
> was drafted from what the code really does, as of 2026-11-29. It is a
> starting point: the placeholders below must be filled in, and a lawyer (or
> the Commission d'accès à l'information's guides) should confirm the Law 25
> points before a real public launch. Placeholders are written
> `[TO COMPLETE: …]` / `[À COMPLÉTER : …]` and highlighted on the page; the
> page also shows a "draft" banner, to remove once it is final.

## Placeholders to fill (both languages)

1. Name of the operator (person or business) running Suzaire.
2. Name and title of the person in charge of the protection of personal
   information (by default, under Law 25, the person with the highest
   authority in the business).
3. Contact email address (appears twice: "Who is responsible" and "Your
   rights").
4. What Cloudflare Workers Logs keep (observability is on in
   `wrangler.jsonc`) and for how long.
5. Data location: region of the D1 database and of the R2 bucket (see the
   Cloudflare dashboard; a location hint or jurisdiction can be set), and
   Cloudflare's contractual commitments (DPA).
6. The assessment made before communicating information outside Québec.
7. A way to revoke one AI agent without deleting the account (no UI today;
   remove the sentence if none is added).
8. Retention period of security counters (`rate_limit`) and technical logs.
9. Database backups: whether D1 Time Travel (point-in-time restore, kept by
   Cloudflare for a period that depends on the plan) means deleted data
   survives for a while, and for how long.
10. How to request a copy of one's data in a structured, commonly used format
    until an export feature exists.
11. Confidentiality incident procedure: assessment, incident register,
    notification of the Commission and of the people concerned (risk of
    serious injury), time frame.
12. How users are told about significant changes to the policy.
13. Then: remove the draft banner (`draft` key) and update `LAST_UPDATED` in
    `app/privacy/page.tsx`.

## Law 25 points to confirm with a lawyer

- Whether a personal, possibly free, tool used by a few people is an
  "enterprise" under the Act respecting the protection of personal information
  in the private sector, and what that changes.
- Designation and publication of the person in charge (title and contact on
  the website).
- Governance policies required by section 3.2 (published in simple terms).
- Privacy impact assessment before communicating information outside Québec
  (Cloudflare, GitHub, the AI agent's provider), and whether the agent
  provider counts as a communication by us or by the user.
- Consent: is using the service and clicking "Allow" for an agent enough, or
  is separate, explicit consent needed for some items (none are sensitive
  today, but cover letters may contain sensitive information).
- Right to portability (in force since September 2024): an export feature in
  a structured, commonly used technological format is probably required.
- Retention and destruction: are backups (D1 Time Travel) and logs compatible
  with "delete my account" being immediate, and how to say so.
- Incident register and notification duties.
- Cookies: the session, `lang` and flow cookies are functional only; confirm
  no consent banner is needed.
- Whether the policy must also cover users outside Québec (PIPEDA, GDPR).

## What the app does today (checked in the code)

- Collected: email, name, time zone, password hash (`account.password`),
  GitHub profile and access token (scopes `read:user`, `user:email`),
  offers, history, cover letters (R2), sessions (IP, user agent), OAuth
  clients, consents and tokens, rate-limit counters (IP and path).
- No analytics, no advertising, no email sending, fonts self-hosted at build.
- Account deletion: `lib/account.ts` (everything erased at once).
- No export, no time zone or profile editing UI, no per-agent revocation UI.
