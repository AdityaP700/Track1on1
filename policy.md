**Track1on1**

Developer Privacy & Compliance Guide

This document tells you exactly what to build to make Track1on1 legally compliant and technically correct - based on how Trakyo (a similar product) handles privacy and data. Read this before writing any tracking code.

Version 1.0 • June 2026 • For internal developer use only

**1\. What Track1on1 Collects and Why**

There are two types of people in the system. Customers (the creators who pay for Track1on1) and End Users (the followers who click links and buy).

**From Customers (creators using Track1on1):**

- Name, email, company name - for their account
- Login credentials and OAuth tokens - to connect their YouTube, Instagram, Twitter
- Payment details - processed through Stripe, never stored by us
- API keys and webhook secrets - for platform integrations

**From End Users (their followers who click links):**

- A unique visitor ID - generated when they click a Smart Link
- Cookie - set for 90 days in their browser
- Local storage backup - if cookies are blocked
- Browser fingerprint - browser type, screen size, timezone, language, OS
- IP address - city level only, never exact location
- Referrer URL - where they came from
- Email - only if they fill a form on the creator's sales page

| **NEVER COLLECT** | Do not collect: race, religion, health data, biometric data, precise GPS, government IDs, financial login credentials, or any sensitive personal information. |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |

**2\. The Three Things You Must Build**

Everything in Track1on1 depends on three core pieces working together:

**Piece 1 - Smart Link (plants the cookie)**

When someone clicks a Track1on1 Smart Link, your server must immediately:

- Generate a unique visitor ID (e.g. t1_abc123xyz)
- Set a first-party cookie called t1_visitor - expires in 90 days
- Set the same value in localStorage as a fallback
- Save to database: visitor ID, platform, video ID (YouTube only), timestamp, IP (city only), referrer
- Redirect the visitor to the creator's actual page

**Piece 2 - Email Capture Script (links visitor to email)**

This is a tiny JavaScript snippet the creator adds to their sales page. It watches for when a visitor types their email and silently links it to their visitor ID.

- Read the t1_visitor cookie or localStorage
- Watch all email input fields on the page
- When email is typed - send visitor ID + email to your API endpoint
- Your API updates the click record with the email address

**Piece 3 - Webhook Receiver (catches the sale)**

One API endpoint that receives events from all platforms (Stripe, Whop, Skool, Calendly etc). When a sale fires:

- Extract the customer email from the webhook payload
- Look up the clicks database for a matching email in last 30 days
- If found - write an attribution record connecting the sale to the Smart Link
- Mark the click as converted
- Dashboard updates instantly

| **HOW THEY CONNECT** | Smart Link plants visitor ID → Email capture links email to visitor ID → Webhook fires with email → Attribution engine matches email to visitor ID → Sale attributed to exact source |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |

**3\. Cookie & Tracking Rules**

| **Rule**                     | **What to build**                                                                  | **Why**                                    |
| ---------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------ |
| First-party cookies only     | Never set third-party cookies. Only set cookies on your own domain (track1on1.com) | Legal requirement - GDPR                   |
| 90 day expiry                | Set cookie maxAge to 90 days exactly                                               | Industry standard for attribution          |
| localStorage fallback        | If cookie is blocked, store same visitor ID in localStorage                        | Covers in-app browsers (Instagram, TikTok) |
| Cookie consent banner        | Show consent banner before setting any cookie for EU users                         | GDPR legal requirement                     |
| Honor Do Not Track           | Check navigator.doNotTrack - if enabled, do not set cookie                         | Legal requirement                          |
| Honor GPC signal             | Check Sec-GPC header - if present, do not track                                    | California legal requirement               |
| No sensitive data in cookies | Only store the visitor ID - nothing personal                                       | Data minimization                          |

**4\. Data Storage Rules**

| **Data Type**                             | **How long to keep it**                               | **Action after**                      |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------- |
| Customer account data                     | While active + 180 days after they cancel             | Delete permanently                    |
| End user tracking data (cookies)          | 90 days                                               | Auto expire                           |
| End user event data (clicks, conversions) | 12 months                                             | Delete or anonymize                   |
| YouTube API data (video metadata)         | While YouTube is connected + 30 days after disconnect | Delete within 30 days                 |
| YouTube OAuth tokens                      | Revoke immediately when user disconnects              | Delete from database                  |
| API usage logs                            | 12 months                                             | Delete                                |
| Aggregated analytics                      | Forever - but anonymized only                         | Remove all personal identifiers first |

| **IMPORTANT** | Build a cron job that automatically deletes or anonymizes data older than its retention period. This is not optional - it is a legal requirement. |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |

**5\. YouTube Integration Rules**

This is the most regulated part. Google has strict rules about what you can and cannot do with YouTube API data.

**What you CAN do with YouTube data:**

- Pull video titles, IDs, publish dates, view counts
- Associate a sale or click with a specific video ID
- Display video metadata on the Track1on1 dashboard
- Cache YouTube data locally - refresh at least every 30 days

**What you CANNOT do with YouTube data:**

- Use YouTube data to train any AI or machine learning model
- Sell YouTube data to anyone
- Share YouTube data with advertising networks
- Use it for any purpose other than attribution tracking

**YouTube disconnect flow - build exactly this:**

- User clicks Disconnect YouTube in Settings
- Your app immediately stops pulling new YouTube data
- Immediately revoke OAuth token with Google programmatically
- Delete all stored YouTube data within 7 days
- Anonymize any attribution records that reference YouTube video IDs

| **OAUTH RULE** | When a user disconnects YouTube, you must programmatically call Google's token revocation endpoint immediately. Do not wait. Do not just delete it from your database - actually revoke it with Google. |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

**6\. Security Requirements**

Build all of these before launch - not after:

| **Security Feature**         | **What to build**                                         | **Priority** |
| ---------------------------- | --------------------------------------------------------- | ------------ |
| HTTPS everywhere             | Force all traffic through HTTPS - no HTTP allowed         | 🔴 Legal     |
| Encrypt data at rest         | Encrypt all personal data stored in Firebase              | 🔴 Legal     |
| Encrypt data in transit      | Use TLS 1.2+ for all API calls                            | 🔴 Legal     |
| Multi-tenant isolation       | One user can never see another user's data                | 🔴 Legal     |
| Hash emails for ad platforms | If sending to Meta/Google Ads - SHA-256 hash emails first | 🔴 Legal     |
| Input validation             | Validate and sanitize all incoming webhook payloads       | 🟡 Important |
| Rate limiting                | Limit API calls per user to prevent abuse                 | 🟡 Important |
| Bot/fraud filtering          | Detect and ignore automated clicks and fake traffic       | 🟡 Important |
| Access controls              | Only authenticated users can see their own data           | 🔴 Legal     |
| Security monitoring          | Log and alert on suspicious activity                      | 🟡 Important |

**7\. Pages You Must Build**

These pages are legally required - not optional:

| **Page**                | **What it must include**                                                     | **Priority** |
| ----------------------- | ---------------------------------------------------------------------------- | ------------ |
| Privacy Policy          | What data you collect, why, how long you keep it, user rights, contact email | 🔴 Legal     |
| Terms of Service        | Usage rules, payment terms, refund policy, limitations of liability          | 🔴 Legal     |
| Cookie Consent Banner   | Ask for cookie permission before tracking EU users                           | 🔴 Legal     |
| Data Deletion Page      | Form for users to request their data be deleted                              | 🔴 Legal     |
| Settings > Integrations | Show all connected platforms with a Disconnect button for each               | 🟡 Important |
| Settings > Privacy      | Let users export their data, delete account, opt out of tracking             | 🟡 Important |

**8\. API Endpoints to Build**

These are all the backend endpoints needed for the full system:

**Smart Link & Tracking:**

**GET /s/:platform/:id → Smart Link redirect + cookie plant**

**POST /api/identify → Link email to visitor ID**

**POST /api/track/pageview → Record page visit**

**Webhooks:**

**POST /webhooks/stripe → Stripe payment events**

**POST /webhooks/whop → Whop membership events**

**POST /webhooks/skool → Skool member events**

**POST /webhooks/calendly → Calendly booking events**

**POST /webhooks/gohighlevel → GoHighLevel events**

**POST /webhooks/:platform → Universal webhook receiver**

**Privacy & Compliance:**

**POST /api/privacy/delete → Delete all data for a user**

**GET /api/privacy/export → Export all data for a user**

**POST /api/privacy/optout → Opt user out of tracking**

**GET /api/privacy/status → Check user's tracking status**

**YouTube:**

**GET /api/youtube/connect → Start YouTube OAuth flow**

**GET /api/youtube/callback → Handle OAuth callback**

**POST /api/youtube/disconnect → Revoke token + delete data**

**GET /api/youtube/videos → Fetch user's video list**

**9\. User Rights You Must Support**

Any user can make these requests and you must respond within 30 days:

| **Right**   | **What the user can ask**       | **What you must do**                     |
| ----------- | ------------------------------- | ---------------------------------------- |
| Access      | Show me all data you have on me | Export everything and send it            |
| Deletion    | Delete all my data              | Delete from all databases within 30 days |
| Correction  | Fix this wrong information      | Update the record                        |
| Portability | Give me my data in a file       | Export as JSON or CSV                    |
| Opt Out     | Stop tracking me                | Set opt-out flag - never track again     |
| Object      | I object to this processing     | Stop processing their data               |

**10\. Full Build Checklist**

Use this to track what's done before launch:

| **Task**                                        | **Category** | **Priority** |
| ----------------------------------------------- | ------------ | ------------ |
| Smart Link redirect system with cookie planting | Core Feature | 🔴 Legal     |
| localStorage fallback for cookie                | Core Feature | 🔴 Legal     |
| Email capture script for sales pages            | Core Feature | 🔴 Legal     |
| Universal webhook receiver endpoint             | Core Feature | 🔴 Legal     |
| Attribution matching engine                     | Core Feature | 🔴 Legal     |
| YouTube OAuth connect + disconnect              | YouTube      | 🔴 Legal     |
| YouTube token revocation on disconnect          | YouTube      | 🔴 Legal     |
| YouTube data deletion within 7 days             | YouTube      | 🔴 Legal     |
| Cookie consent banner for EU users              | Compliance   | 🔴 Legal     |
| Privacy Policy page                             | Compliance   | 🔴 Legal     |
| Terms of Service page                           | Compliance   | 🔴 Legal     |
| Data deletion endpoint                          | Compliance   | 🔴 Legal     |
| Data export endpoint                            | Compliance   | 🔴 Legal     |
| Do Not Track signal handling                    | Compliance   | 🔴 Legal     |
| GPC signal handling                             | Compliance   | 🔴 Legal     |
| HTTPS enforcement                               | Security     | 🔴 Legal     |
| Data encryption at rest                         | Security     | 🔴 Legal     |
| Email hashing before ad platforms               | Security     | 🔴 Legal     |
| Multi-tenant data isolation                     | Security     | 🔴 Legal     |
| 90 day cookie expiry                            | Data Rules   | 🟡 Important |
| 12 month event data retention + auto delete     | Data Rules   | 🟡 Important |
| 180 day account data retention after cancel     | Data Rules   | 🟡 Important |
| Device fingerprinting fallback                  | Tracking     | 🟡 Important |
| Bot and fraud traffic filtering                 | Security     | 🟡 Important |
| Rate limiting on all API endpoints              | Security     | 🟡 Important |
| Instagram bio Smart Link                        | Platform     | 🟡 Important |
| Twitter bio Smart Link                          | Platform     | 🟡 Important |
| YouTube description Smart Link                  | Platform     | 🟡 Important |
| Dashboard attribution display                   | Frontend     | 🟡 Important |
| Settings > Disconnect integrations              | Frontend     | 🟡 Important |

**Important Note**

This guide is based on how Trakyo (trakyo.io) - a similar attribution platform - handles privacy and compliance. Track1on1 should follow the same standards. All legal requirements listed here apply globally. Consult a lawyer before launch if serving EU or California users at scale.

For questions: share this document with your developer and use it as the technical spec for the privacy and tracking layer of Track1on1.