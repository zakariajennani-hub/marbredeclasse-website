# WhatsApp order confirmation and anti-abuse setup

## WhatsApp Manager template (required before production activation)

Create and submit a **Utility** template in WhatsApp Manager:

- Name: `mdc_demande_confirmation_v1`
- Language: French (`fr`)
- Header: none
- Body (keep the six variables in this exact order):

```text
Bonjour {{1}}, nous avons reçu une demande concernant : {{2}}.
Prix du produit : {{3}}.
Ville de livraison : {{4}}.
Frais de livraison : {{5}}.
Total estimé : {{6}}.

Notre équipe vous contactera pour vous donner les informations complémentaires.
Si vous êtes bien à l'origine de cette demande, confirmez ci-dessous.
Si vous n'avez rien demandé, signalez-le afin que nous ne vous recontactions pas.
```

Add two **Quick Reply** buttons in this order:
1. `Je confirme ma demande`
2. `Je n'ai rien demandé`

The template must be approved before the API can send it. The second button creates a global no-contact suppression record for that WhatsApp number. The template is a transactional confirmation, not a marketing message.

Optional Vercel environment variables:
- `WHATSAPP_CONFIRMATION_TEMPLATE_NAME=mdc_demande_confirmation_v1`
- `WHATSAPP_CONFIRMATION_TEMPLATE_LANGUAGE=fr`

The existing `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` are reused. Do not expose them in client code.

## Cloudflare Turnstile

Create a Turnstile widget for the website hostnames that submit orders. Add:
- `VITE_TURNSTILE_SITE_KEY` to Vercel (public/build-time)
- `TURNSTILE_SECRET_KEY` to Vercel (secret/runtime)
- `TURNSTILE_REQUIRED=true` only after every order form, including the separate `marbredeclasse.shop` Offer 14 form, sends a Turnstile token.

Turnstile tokens must be verified server-side with Cloudflare Siteverify. Tokens expire after five minutes and are single-use.

## Separate Offer 14 landing page

The public `marbredeclasse.shop/offers/14` landing page is not attached to the `marbredeclasse-website` Vercel project. Before enabling the new confirmation flow for that page, update its own form to send:
- `contact_consent: true` only after the visitor ticks an unchecked consent checkbox
- `submission_device_id` (random first-party UUID)
- `submission_request_id` (existing requestId)
- `form_started_at`
- `website` (empty honeypot)
- `turnstile_token`

Do not send the WhatsApp confirmation message unless explicit contact consent is true. Requests without consent must not be assigned to sales staff or sent to Meta as Leads.

If the external landing page continues sending order details to the Telegram group for ingestion by `api/telegram-shop-webhook`, include these explicit fields in the Telegram message:
- `Consentement WhatsApp : Oui` only when the visitor ticked the unchecked consent box; otherwise send `Non`.
- `Device ID : <random first-party UUID>` (never a raw fingerprint).
- `Turnstile token : <single-use token>` so the server can verify it before importing the request.

Do not include a raw IP address in the Telegram message. The current Telegram importer hashes the device ID and applies phone/device rate limits; the main website API additionally hashes the server-observed IP.
