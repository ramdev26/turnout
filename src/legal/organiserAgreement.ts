import { ORGANISER_AGREEMENT_LAST_UPDATED, ORGANISER_AGREEMENT_TITLE } from './versions';

export type LegalSection = {
  heading?: string;
  paragraphs: string[];
  bullets?: string[];
};

export type LegalDocument = {
  title: string;
  eyebrow: string;
  lastUpdated: string;
  intro?: string[];
  sections: LegalSection[];
};

export const ORGANISER_AGREEMENT_DOC: LegalDocument = {
  title: ORGANISER_AGREEMENT_TITLE,
  eyebrow: 'bigturnout.co  ·  Scale Beyond Private Limited',
  lastUpdated: ORGANISER_AGREEMENT_LAST_UPDATED,
  intro: [
    'Please Read Before You Sign Up',
    'This Organiser Agreement is the contract between you and Turnout for selling tickets on the Platform. By ticking "I agree to the Organiser Agreement" during sign-up, or by creating or publishing an event, you confirm you have read, understood and agreed to this Agreement. If you do not agree, do not complete sign-up.',
  ],
  sections: [
    {
      heading: '1. Who This Agreement Is Between',
      paragraphs: [
        'This Organiser Agreement (the "Agreement") is between you, the organiser creating an account to sell tickets (the "Organiser", "you"), and Scale Beyond Private Limited, a company incorporated in Sri Lanka, trading as Turnout ("Turnout", "we", "us", "our"), operator of the platform at bigturnout.co (the "Platform").',
        'This Agreement sits alongside our Terms & Conditions, Privacy Policy and Refund Policy, which are incorporated by reference. If there is a conflict between this Agreement and the general Terms on an organiser-specific matter, this Agreement applies.',
      ],
    },
    {
      heading: '2. Eligibility & Your Account',
      paragraphs: [
        '2.1 Eligibility — To register as an Organiser you must be at least 18 years of age and legally able to enter into a binding contract under the laws of Sri Lanka. If you register on behalf of a company or organisation, you confirm you are authorised to bind that entity, and "you" includes that entity.',
        '2.2 Accurate Information — You agree to provide accurate, current and complete information at sign-up and to keep it up to date, including your legal name or registered entity, contact details and payout bank account.',
        '2.3 Account Security — You are responsible for keeping your login details secure and for all activity under your account. Notify us at admin@bigturnout.co if you suspect unauthorised access.',
      ],
    },
    {
      heading: "3. Turnout's Role",
      paragraphs: [
        'Turnout provides the technology and payment-facilitation services that let you create a branded event page, set ticket types and pricing, sell tickets, collect payment, manage attendees and check guests in.',
        'You are the seller and organiser of your events, not Turnout. Turnout is not a party to the contract between you and an attendee, and does not promote, run, or take responsibility for your event. We do not guarantee uninterrupted availability of the Platform and are not liable for losses caused by service interruptions, maintenance or factors beyond our reasonable control.',
      ],
    },
    {
      heading: '4. Your Responsibilities as an Organiser',
      paragraphs: [],
      bullets: [
        'You are solely responsible for planning, promoting, delivering and running your event safely and lawfully, and for obtaining all permits, licences and approvals required.',
        'You are responsible for the accuracy of all event information you publish, including date, time, venue, line-up, pricing and your event\'s ticket terms and conditions.',
        'You must publish clear and lawful ticket terms and conditions for each event, and you confirm those terms are accurate.',
        'You must not use the Platform for any unlawful, fraudulent or misleading purpose, to sell tickets for an event you do not intend to hold, or to collect payments unrelated to genuine event ticket sales.',
        'You are responsible for honouring refunds where your event is cancelled or postponed, in line with Section 7 and your published ticket terms.',
      ],
    },
    {
      heading: '5. Fees & Billing',
      paragraphs: [
        'Turnout operates a pay-as-you-sell pricing model. Current pricing is published in full at bigturnout.co/pricing and forms part of this Agreement. In summary:',
      ],
      bullets: [
        'Free events: No platform fee. A "Powered by Turnout" badge is shown on the event page.',
        'Bring your own gateway: A flat fee per ticket sold, as stated on the pricing page. Ticket revenue is collected directly into your own connected payment gateway account. The per-ticket fee is charged on a weekly basis to the payment card you save under your Billing settings, based on tickets sold that week.',
        'Use our gateway (Turnout Pay): A percentage fee per ticket, as stated on the pricing page, deducted from ticket revenue before settlement to you.',
        'Direct bank transfer: Where enabled for your event, attendees pay the ticket price directly into your nominated bank account. Turnout does not collect or hold these funds, and you are responsible for confirming receipt and reconciling paid tickets. Any platform fee for tickets paid by bank transfer is as stated on the pricing page or as otherwise agreed with you.',
      ],
    },
    {
      heading: '5.1 Billing Card',
      paragraphs: [
        'If you use the bring-your-own-gateway plan, you must add and maintain a valid payment card under your Billing settings before publishing a paid event. We may suspend ticket sales or account access if a billing charge fails or a valid card is not maintained.',
      ],
    },
    {
      heading: '5.2 Taxes',
      paragraphs: [
        'You are responsible for determining and remitting any taxes applicable to your ticket sales. Turnout does not provide tax advice.',
      ],
    },
    {
      heading: '5.3 Pricing Changes',
      paragraphs: [
        'We may update pricing with prior notice to registered Organisers. Continued use of the Platform after a pricing change takes effect means you accept the new pricing.',
      ],
    },
    {
      heading: '6. Settlement & Payout',
      paragraphs: [
        'Where you use Turnout Pay, we collect ticket payments on your behalf, deduct our fee, and process settlement of your share to your nominated bank account. Payout is processed one (1) business day after your event concludes. The time for funds to reach your account after processing depends on your bank and the payment provider, and is not guaranteed to be immediate.',
        'Where you bring your own gateway, or collect payment by direct bank transfer, ticket revenue is received directly into your own account and Turnout does not hold those funds. You are responsible for providing accurate payout and billing details. Turnout is not responsible for delays or misdirected payments caused by incorrect details you supply.',
      ],
    },
    {
      heading: '7. Refunds',
      paragraphs: [
        'Tickets are non-refundable except where an event is cancelled or postponed, or as otherwise stated in your published ticket terms, and in line with our Refund Policy. Where a refund is due, it is made to the original payment method used at the time of purchase.',
        'You are responsible for the underlying refund obligation to your attendees. Where you instruct a refund, or where an event is cancelled, Turnout will facilitate processing it through the payment gateway. Turnout does not make refund decisions on your behalf but may intervene in cases of consumer harm, fraud, or regulatory requirement.',
      ],
    },
    {
      heading: '8. Attendee Data',
      paragraphs: [
        'Attendee information collected through the Platform for your events, including names, contact details and ticket details, is made available to you so you can manage and communicate about your events.',
        'You are an independent controller of the attendee data you receive. You must handle it in compliance with applicable Sri Lankan law, including the Personal Data Protection Act, No. 9 of 2022, use it only for lawful purposes connected to your events, and only send marketing where the attendee has consented. You must not sell attendee data or use it in a way the attendee has not agreed to.',
      ],
    },
    {
      heading: '9. Marketing & Publicity',
      paragraphs: [
        '9.1 Licence to Use Event Content — You grant Turnout a non-exclusive, royalty-free, worldwide licence to capture, reproduce and use photographs, video, audio and other content from or about your events ("Event Content") for Turnout\'s marketing, promotional, portfolio and case-study purposes, across any media now known or developed later, including Turnout\'s website, social media, advertising and sales materials.',
        '9.2 Name & Branding — This licence includes the right to use your name, your event names, logo and branding in connection with such marketing, to identify you as a Turnout customer and to describe the services Turnout provided.',
        '9.3 Attendee Consents — You are responsible for ensuring your event terms and on-site signage obtain any attendee consents required for photography and recording at your events. Turnout will use Event Content in good faith and in a manner consistent with your brand.',
        '9.4 Removal Requests — You may request in writing that Turnout stop using a specific item of Event Content, and Turnout will comply within a reasonable period for future use.',
      ],
    },
    {
      heading: '10. Prohibited Use & Suspension',
      paragraphs: [
        'We may suspend or terminate your account, remove an event, or withhold a payout, immediately and without notice, if we reasonably believe you have breached this Agreement, engaged in fraudulent or unlawful activity, or created a risk to attendees, to other users, or to the integrity of the Platform. Fees already incurred on tickets sold remain payable.',
      ],
    },
    {
      heading: '11. Liability',
      paragraphs: [
        'Turnout provides the Platform and payment-facilitation services only and is not liable for your events, including their cancellation, postponement, quality, safety, or any act or omission of you, your staff, contractors or attendees.',
        'You indemnify and hold Turnout harmless against any claims, losses, liabilities, costs or expenses arising out of your events, your breach of this Agreement, or any claim by an attendee in connection with your events.',
        'If Turnout is ever found legally responsible for a loss to you under this Agreement, the most Turnout will have to pay in total is the higher of (a) the total platform fees Turnout earned from your events in the three (3) months before the claim, or (b) LKR 25,000. This is the maximum, to the fullest extent allowed by law. Nothing in this Agreement limits any liability that cannot be limited under Sri Lankan law.',
        'Neither party is liable for failure or delay caused by circumstances beyond its reasonable control, including severe weather, natural disasters, government restrictions or public emergencies.',
      ],
    },
    {
      heading: '12. Term & Termination',
      paragraphs: [
        'This Agreement takes effect when you accept it at sign-up and continues while your account is active. You may close your account at any time by contacting admin@bigturnout.co, provided any pending events and payouts are settled. Either party may terminate for a material breach that is not remedied within seven (7) days of written notice. Sections that by their nature should survive termination, including fees owed, liability, indemnity and the marketing licence for Event Content already created, continue to apply.',
      ],
    },
    {
      heading: '13. Changes to This Agreement',
      paragraphs: [
        'We may update this Agreement from time to time. For material changes we will notify registered Organisers by email and update the "Last updated" date above. Continued use of the Platform after the change takes effect means you accept the updated Agreement.',
      ],
    },
    {
      heading: '14. Governing Law',
      paragraphs: [
        'This Agreement is governed by the laws of Sri Lanka, and the parties submit to the exclusive jurisdiction of the courts of Sri Lanka.',
      ],
    },
    {
      heading: '15. How You Accept',
      paragraphs: [
        'You accept this Agreement by ticking the acceptance box at sign-up and completing registration, or by creating or publishing an event on the Platform. We record the version of this Agreement in force, together with the date and time of your acceptance, as evidence of the agreement between us.',
      ],
    },
    {
      heading: '16. Contact',
      paragraphs: [
        'Registered name: Scale Beyond Private Limited (trading as Turnout)',
        'Registered address: 5 De Fonseka Rd, Colombo 00500',
        'Phone: 0785478014',
        'Email: admin@bigturnout.co',
        'Website: bigturnout.co',
      ],
    },
  ],
};
