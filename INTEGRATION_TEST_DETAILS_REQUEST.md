# Track1on1 Integration Testing Details Request

Use this document to collect the details needed to run real end-to-end integration tests for Track1on1.

Please share **test-mode credentials wherever possible**. Do not send production admin passwords. If a secret/API key is shared for testing, rotate it after testing is complete.

## Goal

We need to test this full flow for each supported platform:

1. Track1on1 creates or uses a smartlink.
2. A user clicks the smartlink from email, YouTube, Instagram bio, DM, or another source.
3. The user lands on the destination platform, such as a form, checkout, booking page, course checkout, or CRM flow.
4. The platform sends a webhook back to Track1on1.
5. Track1on1 attributes the conversion back to the original smartlink, visitor, content, and source.

## How To Send The Details

For each platform, send the details in this format:

```text
Platform:
Account owner/admin email:
Test URL:
Webhook configured? yes/no
Webhook URL used:
Signing secret:
OAuth client ID:
OAuth client secret:
API key:
Custom fields created:
Can we trigger a test event? yes/no
Notes:
```

If a field does not apply, write `N/A`.

## Global Details Needed Once

```text
Workspace slug:
Public backend/webhook URL:
Test recipient email:
Test buyer email:
Default test destination URL:
```

Expected webhook URL format:

```text
https://YOUR_PUBLIC_BACKEND_URL/webhooks/YOUR_WORKSPACE_SLUG/PROVIDER
```

Example:

```text
https://example.ngrok-free.app/webhooks/acme/typeform
```

## Required Attribution Fields

Where the platform supports hidden fields, metadata, custom fields, or URL parameters, create/pass these fields:

```text
t1o1_smart_link_id
t1o1_visitor_id
t1o1_content_id
```

Optional but useful:

```text
t1o1_workspace_slug
utm_source
utm_medium
utm_campaign
utm_content
```

## Platform Checklist

### Typeform

Needed:

```text
Typeform form URL:
Webhook URL configured:
Webhook signing secret, if enabled:
Hidden fields added:
- t1o1_smart_link_id
- t1o1_visitor_id
- t1o1_content_id
Can submit test response? yes/no
```

### Tally

Needed:

```text
Tally form URL:
Webhook URL configured:
Tally signing secret, if enabled:
Hidden fields added:
- t1o1_smart_link_id
- t1o1_visitor_id
- t1o1_content_id
Can submit test response? yes/no
```

### Stripe

Use Stripe test mode.

Needed:

```text
Stripe test secret key:
Stripe webhook signing secret:
Test product/price/checkout link:
Can create test checkout session? yes/no
Can pass client_reference_id or metadata? yes/no
```

Track1on1 should receive checkout/payment events with the smartlink ID in:

```text
client_reference_id
```

or metadata:

```text
t1o1_smart_link_id
t1o1_visitor_id
t1o1_content_id
```

### Calendly

Needed:

```text
Calendly booking link:
Calendly webhook signing key:
Webhook URL configured:
Event type enabled, e.g. invitee.created:
Can pass tracking params in booking URL? yes/no
Can book a test meeting? yes/no
```

### Cal.com

Needed:

```text
Cal.com booking link:
Cal.com webhook secret:
Webhook URL configured:
Event type enabled, e.g. BOOKING_CREATED:
Can pass metadata/UTM params? yes/no
Can book a test meeting? yes/no
```

### Whop

Needed:

```text
Whop app/client ID:
Whop client secret:
Whop webhook signing secret:
Test product/checkout/membership link:
Can trigger test payment/membership event? yes/no
OAuth redirect URI configured:
```

### Teachable

Needed:

```text
Teachable school URL:
School ID:
OAuth client ID:
OAuth client secret:
Test course/product checkout link:
Webhook/API event setup details:
Can pass custom fields or URL params? yes/no
Can trigger test enrollment/payment? yes/no
```

### Kajabi

Needed:

```text
Kajabi offer/checkout URL:
Webhook/API credentials or automation webhook details:
Webhook URL configured:
Can pass custom fields or URL params? yes/no
Can trigger test purchase? yes/no
```

### GoHighLevel

Needed:

```text
GHL location/account ID:
OAuth client ID:
OAuth client secret:
Webhook verification/public key details, if available:
Form/funnel/order link:
Webhook URL configured:
Custom fields created:
- t1o1_smart_link_id
- t1o1_visitor_id
- t1o1_content_id
Can trigger test lead/order/opportunity event? yes/no
```

### HubSpot

Needed:

```text
HubSpot app client ID:
HubSpot client secret:
HubSpot portal/account ID:
Webhook configured? yes/no
Webhook event types:
Test form/meeting/deal flow URL:
```

Create these contact/deal properties if possible:

```text
t1o1_smart_link_id
t1o1_visitor_id
t1o1_content_id
```

### Salesforce

Needed:

```text
Salesforce connected app client ID:
Salesforce client secret:
Test org login/OAuth access details:
CDC/event relay setup details:
Webhook/relay endpoint configured:
Can trigger test Opportunity Closed Won? yes/no
```

Create this custom Opportunity field:

```text
T1o1_Smart_Link_Id__c
```

### Close CRM

Needed:

```text
Close API key:
Close webhook signing secret:
Webhook URL configured:
Test lead/opportunity details:
Can trigger won opportunity event? yes/no
Where will smartlink ID be stored?:
```

### ClickFunnels

Needed:

```text
ClickFunnels funnel/order/form URL:
ClickFunnels webhook signing secret:
Webhook URL configured:
Can pass custom attributes or UTMs? yes/no
Can trigger test order/form submission? yes/no
```

### Kit / ConvertKit

Needed:

```text
Kit OAuth client ID:
Kit client secret:
Kit API key, if OAuth is not available for the test:
Form/landing page URL:
Webhook/event setup details:
Can trigger subscriber or purchase event? yes/no
```

Create custom subscriber fields if possible:

```text
t1o1_smart_link_id
t1o1_visitor_id
t1o1_content_id
```

## Testing Priority

Start with these first:

```text
1. Tally
2. Stripe test mode
3. Calendly
4. Cal.com
5. HubSpot
6. Whop
```

These cover the most important categories:

```text
Forms
Payments
Bookings
CRM attribution
Community/course checkout
```

## Security Notes

Only share:

```text
Test mode API keys
Webhook signing secrets
OAuth app credentials
Temporary test accounts
```

Do not share:

```text
Personal login passwords
Production payment secrets unless absolutely required
Customer data exports
Private user data
```

After testing:

```text
Rotate API keys/secrets that were shared.
Remove temporary webhook URLs.
Disable test apps that are no longer needed.
```
