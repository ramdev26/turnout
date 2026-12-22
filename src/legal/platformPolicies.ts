import type { LegalDocument } from './organiserAgreement';
import {
  ORGANISER_AGREEMENT_LAST_UPDATED,
  PLATFORM_PRIVACY_VERSION,
  PLATFORM_REFUND_VERSION,
  PLATFORM_TERMS_VERSION,
} from './versions';

/** Platform Terms & Conditions (attendees and general platform use). */
export const PLATFORM_TERMS_DOC: LegalDocument = {
  title: 'Terms & Conditions',
  eyebrow: 'bigturnout.co  ·  Scale Beyond Private Limited',
  lastUpdated: ORGANISER_AGREEMENT_LAST_UPDATED,
  intro: [
    `Version ${PLATFORM_TERMS_VERSION}. These Terms & Conditions govern your use of the Turnout platform at bigturnout.co (the "Platform"), operated by Scale Beyond Private Limited trading as Turnout ("Turnout", "we", "us").`,
    'By creating an account, browsing, buying tickets, or otherwise using the Platform, you agree to these Terms. If you do not agree, do not use the Platform.',
  ],
  sections: [
    {
      heading: '1. Who we are',
      paragraphs: [
        'Turnout is a ticketing and event technology platform. Organisers create event pages and sell tickets; attendees purchase tickets and manage bookings. Turnout provides the technology and payment-facilitation tools described on the Platform.',
      ],
    },
    {
      heading: '2. Accounts',
      paragraphs: [
        'You must provide accurate information and keep your login credentials secure. You are responsible for activity under your account. Notify us at admin@bigturnout.co if you suspect unauthorised access. We may suspend or terminate accounts that breach these Terms or create risk to users or the Platform.',
      ],
    },
    {
      heading: '3. Organisers and attendees',
      paragraphs: [
        'If you register as an organiser, the Turnout Organiser Agreement also applies and controls on organiser-specific matters. Organisers are the sellers of their events; Turnout is not a party to the contract between an organiser and an attendee.',
        'Attendees should review each event\'s published ticket terms and the organiser\'s terms before purchasing. Ticket availability, pricing, and event details are set by the organiser.',
      ],
    },
    {
      heading: '4. Payments',
      paragraphs: [
        'Paid tickets may be processed through Turnout Pay, an organiser\'s connected payment gateway, or other methods enabled for an event (such as bank transfer). Fees and settlement rules for organisers are described in the Organiser Agreement and pricing page.',
      ],
    },
    {
      heading: '5. Acceptable use',
      paragraphs: [
        'You must not use the Platform for unlawful, fraudulent, or misleading purposes; attempt to disrupt or reverse-engineer the Platform; scrape data without permission; or interfere with other users\' access.',
      ],
    },
    {
      heading: '6. Intellectual property',
      paragraphs: [
        'Turnout branding, software, and Platform content belong to Turnout or its licensors. Organisers retain rights in their event content, subject to licences granted in the Organiser Agreement.',
      ],
    },
    {
      heading: '7. Liability',
      paragraphs: [
        'To the fullest extent permitted by Sri Lankan law, Turnout is not liable for organiser events (including cancellation, quality, or safety), third-party payment providers, or losses caused by circumstances beyond our reasonable control. Nothing in these Terms limits liability that cannot be limited by law.',
      ],
    },
    {
      heading: '8. Changes',
      paragraphs: [
        'We may update these Terms from time to time and will update the "Last updated" date above. Continued use after changes take effect means you accept the updated Terms.',
      ],
    },
    {
      heading: '9. Governing law',
      paragraphs: [
        'These Terms are governed by the laws of Sri Lanka. Disputes are subject to the exclusive jurisdiction of the courts of Sri Lanka.',
      ],
    },
    {
      heading: '10. Contact',
      paragraphs: [
        'Scale Beyond Private Limited (trading as Turnout)',
        '5 De Fonseka Rd, Colombo 00500',
        'Email: admin@bigturnout.co · Phone: 0785478014 · Website: bigturnout.co',
      ],
    },
  ],
};

export const PLATFORM_PRIVACY_DOC: LegalDocument = {
  title: 'Privacy Policy',
  eyebrow: 'bigturnout.co  ·  Scale Beyond Private Limited',
  lastUpdated: ORGANISER_AGREEMENT_LAST_UPDATED,
  intro: [
    `Version ${PLATFORM_PRIVACY_VERSION}. This Privacy Policy explains how Scale Beyond Private Limited trading as Turnout ("Turnout", "we", "us") collects, uses, and shares personal data when you use bigturnout.co and related services.`,
    'We handle personal data in line with applicable Sri Lankan law, including the Personal Data Protection Act, No. 9 of 2022, where it applies.',
  ],
  sections: [
    {
      heading: '1. Data we collect',
      paragraphs: [
        'Depending on how you use Turnout, we may collect account details (name, email, password hash, role), organiser business and payout details, ticket purchase and attendee details you provide at checkout, device and usage data (such as IP address, browser type, and pages viewed), and communications you send us.',
      ],
    },
    {
      heading: '2. How we use data',
      paragraphs: [
        'We use personal data to operate the Platform, create and manage accounts, process ticket orders and payments, send transactional messages (verification, tickets, receipts), provide organiser dashboards and check-in tools, prevent fraud and abuse, improve the product, and comply with legal obligations.',
      ],
    },
    {
      heading: '3. Sharing',
      paragraphs: [
        'We share data with organisers for their events (attendee names, contact details, and ticket information needed to run the event); with payment providers to process charges and refunds; with service providers who host or support the Platform under appropriate safeguards; and when required by law or to protect rights, safety, and the integrity of the Platform.',
        'Organisers who receive attendee data are independent controllers of that data for their events and must handle it lawfully.',
      ],
    },
    {
      heading: '4. Retention',
      paragraphs: [
        'We retain personal data for as long as needed to provide the service, meet legal and accounting requirements, resolve disputes, and enforce agreements. Retention periods vary by data type and account activity.',
      ],
    },
    {
      heading: '5. Security',
      paragraphs: [
        'We use reasonable technical and organisational measures to protect personal data. No method of transmission or storage is completely secure; please keep your credentials confidential.',
      ],
    },
    {
      heading: '6. Your choices',
      paragraphs: [
        'You may update account details in your dashboard where available, request access or correction, or ask us to delete data where applicable law allows. Contact admin@bigturnout.co. Marketing messages are only sent where permitted; you can opt out of marketing while still receiving transactional mail needed for tickets and account security.',
      ],
    },
    {
      heading: '7. Changes',
      paragraphs: [
        'We may update this Privacy Policy and will revise the "Last updated" date above. Material changes may also be notified by email to registered users.',
      ],
    },
    {
      heading: '8. Contact',
      paragraphs: [
        'Scale Beyond Private Limited (trading as Turnout)',
        '5 De Fonseka Rd, Colombo 00500',
        'Email: admin@bigturnout.co · Phone: 0785478014',
      ],
    },
  ],
};

export const PLATFORM_REFUND_DOC: LegalDocument = {
  title: 'Refund Policy',
  eyebrow: 'bigturnout.co  ·  Scale Beyond Private Limited',
  lastUpdated: ORGANISER_AGREEMENT_LAST_UPDATED,
  intro: [
    `Version ${PLATFORM_REFUND_VERSION}. This Refund Policy explains when ticket refunds may be available on Turnout and how they are processed.`,
  ],
  sections: [
    {
      heading: '1. Default rule',
      paragraphs: [
        'Tickets purchased through Turnout are non-refundable except where an event is cancelled or postponed, where the organiser\'s published ticket terms provide a refund, or where applicable law requires a refund.',
      ],
    },
    {
      heading: '2. Organiser responsibility',
      paragraphs: [
        'The organiser is the seller of the event and is responsible for the refund obligation to attendees under their ticket terms and this policy. Turnout facilitates processing refunds through the relevant payment channel where instructed or required.',
      ],
    },
    {
      heading: '3. Cancelled or postponed events',
      paragraphs: [
        'If an event is cancelled or postponed, refunds (or other remedies stated in the organiser\'s ticket terms) should be handled in line with those terms and this policy. Where a refund is due, it is made to the original payment method used at purchase where that channel supports it.',
      ],
    },
    {
      heading: '4. Bank transfer tickets',
      paragraphs: [
        'Where attendees pay by direct bank transfer to the organiser, Turnout does not hold those funds. Refunds of bank-transfer payments are arranged between the organiser and the attendee.',
      ],
    },
    {
      heading: '5. Platform intervention',
      paragraphs: [
        'Turnout does not ordinarily decide refunds on an organiser\'s behalf, but may intervene in cases of consumer harm, fraud, or regulatory requirement.',
      ],
    },
    {
      heading: '6. Contact',
      paragraphs: [
        'For ticket refunds, contact the event organiser first using the details on your ticket or confirmation. For Platform support: admin@bigturnout.co.',
      ],
    },
  ],
};
