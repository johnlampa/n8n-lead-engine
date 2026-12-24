# Lead Engine, n8n version

Handles property inquiries from first message to approved reply, using n8n and tools a small team already has. There is no app to host or log in to: staff do everything in Slack.

It is the lighter sibling of a Laravel version that does the same job with its own database and dashboard. [Which one to pick](#n8n-or-custom-code) is below.

Northgate Rentals, its listings and every lead are fictional.

![The lead intake workflow](docs/workflow.png)

## What happens to an inquiry

1. Someone fills in the form. A repeat of the same message within 14 days stops here.
2. AI pulls out the facts: intent, budget, bedrooms, city, timing and urgency. A code step drops any budget or city the sender never wrote.
3. The lead is matched to open listings and scored with plain arithmetic.
4. Renters and owners get a contact and a deal in HubSpot. Repairs and spam don't.
5. AI drafts a reply and posts it to Slack with the original message and the score.
6. A person opens the review form, edits the reply, and sends or declines it.

![A drafted reply in Slack](docs/slack.png)

![Reviewing a reply](docs/review.png)

Off-topic and unclear messages skip the draft and go to a person. Emergencies are flagged by keywords as well as by AI, so either one is enough.

## When something breaks

| Problem | What happens |
| --- | --- |
| The AI provider is down | Three tries, then the message goes to a person unread by AI. Emergency words still flag it. |
| HubSpot is down | The reply still goes to review, with a warning to check HubSpot. |
| The email fails | Slack gets an alert. It isn't retried, because a lost response could mean the customer already has it. |
| Nobody reviews the reply | After 24 hours nothing is sent and Slack gets a reminder. |
| Two identical forms arrive at once | Both are saved, then only the first row continues. |

## Workflows

| File | Purpose |
| --- | --- |
| `lead-intake.json` | The main flow |
| `qualify-message.json` | Reads one message. Shared with the accuracy check. |
| `report-errors.json` | Posts any failed run to Slack |
| `set-up-tables.json` | Creates the `leads` and `listings` tables and adds sample listings |
| `check-accuracy.json` | Scores the AI step on 40 labelled messages |

## Run it

You need Docker, a Slack bot with `chat:write`, a HubSpot service key and an AI key. All have free tiers.

```bash
cp .env.example .env   # fill in the keys
docker compose up -d
```

- Form: http://localhost:5678/form/inquiry
- Editor: http://localhost:5678
- Sent email, caught by Mailpit: http://localhost:8025

Invite the bot to `#leads`. The channel, company name, model, HubSpot stage and time limit are in the **Settings** step of the main workflow.

The review button opens n8n, so reviewers' browsers must be able to reach `WEBHOOK_URL`. Anyone with that link can answer it, so keep the channel private.

## Tests

```bash
node --test
```

These run the code steps straight from the workflow files.

**Check accuracy** scores the AI step on 40 sample messages. One run with `gemini-3.5-flash-lite`:

| Intent | Budget | Bedrooms | City | Timing | Urgency |
| --- | --- | --- | --- | --- | --- |
| 40/40 | 40/40 | 40/40 | 39/40 | 35/40 | 40/40 |

Four of the five timing misses are repairs marked "immediate" where the label says "unknown". Repairs aren't scored on timing, so nothing changes for them. The messages were written for this project, so expect lower numbers on real ones.

## n8n or custom code

| | This version | Laravel version |
| --- | --- | --- |
| Staff work in | Slack and HubSpot | Its own dashboard |
| To change it | Edit a step in n8n | Change code and deploy |
| Good fit | One team, a few hundred leads a month | Several teams, higher volume, audit needs |
| Weak spot | No user roles, limited history | More to build and look after |

I would start a client here and move to code when the rules or the volume outgrow it.

## Limits

- The main path was tested in a real Slack workspace with made-up inquiries. HubSpot, and the failure cases above, were tested with local stand-ins that record each request.
- The review form doesn't record who approved a reply.
- Listings live in an n8n table. A real team would sync them from their property system.
- Lead details stay in n8n's tables and run history. Set a retention period before using real data.
