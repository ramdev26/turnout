import React from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { TurnoutLogo } from '../components/branding/TurnoutLogo';
import { EVENT_THEMES } from '../themes/eventThemes';
import { cardStyleFor } from '../themes/flowUi';
import { ORGANISER_AGREEMENT_DOC, type LegalDocument } from '../legal/organiserAgreement';
import {
  PLATFORM_PRIVACY_DOC,
  PLATFORM_REFUND_DOC,
  PLATFORM_TERMS_DOC,
} from '../legal/platformPolicies';
import { LEGAL_PATHS, ORGANISER_AGREEMENT_VERSION } from '../legal/versions';

const DOCS: Record<string, LegalDocument> = {
  'organiser-agreement': ORGANISER_AGREEMENT_DOC,
  'organizer-agreement': ORGANISER_AGREEMENT_DOC,
  terms: PLATFORM_TERMS_DOC,
  privacy: PLATFORM_PRIVACY_DOC,
  refund: PLATFORM_REFUND_DOC,
  'refund-policy': PLATFORM_REFUND_DOC,
};

const ui = EVENT_THEMES.minimal.ui;

export const LegalDocumentPage: React.FC = () => {
  const { docSlug } = useParams<{ docSlug: string }>();
  const doc = docSlug ? DOCS[docSlug] : undefined;
  if (!doc) {
    return <Navigate to={LEGAL_PATHS.organiserAgreement} replace />;
  }

  const showVersion =
    docSlug === 'organiser-agreement' || docSlug === 'organizer-agreement'
      ? ORGANISER_AGREEMENT_VERSION
      : null;

  return (
    <div className="min-h-screen px-4 py-10 sm:px-6" style={{ background: ui.pageBg, color: ui.text }}>
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold"
            style={{ ...cardStyleFor(ui), color: ui.text }}
          >
            <TurnoutLogo className="h-5 w-auto" />
          </Link>
          <Link to="/" className="text-sm font-semibold underline-offset-2 hover:underline" style={{ color: ui.accent }}>
            Back to sign up
          </Link>
        </div>

        <article className="rounded-2xl border p-6 sm:p-10" style={cardStyleFor(ui)}>
          <p className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: ui.textMuted }}>
            {doc.eyebrow}
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl" style={{ color: ui.text }}>
            {doc.title}
          </h1>
          <p className="mt-2 text-sm" style={{ color: ui.textMuted }}>
            Last updated: {doc.lastUpdated}
            {showVersion ? ` · Version ${showVersion}` : null}
          </p>

          {doc.intro?.map((p) => (
            <p key={p.slice(0, 48)} className="mt-4 text-[15px] leading-7" style={{ color: ui.text }}>
              {p}
            </p>
          ))}

          <div className="mt-8 space-y-8">
            {doc.sections.map((section) => (
              <section key={section.heading || section.paragraphs[0]?.slice(0, 40)}>
                {section.heading ? (
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: ui.text }}>
                    {section.heading}
                  </h2>
                ) : null}
                {section.paragraphs.map((p) => (
                  <p key={p.slice(0, 64)} className="mt-3 text-[15px] leading-7" style={{ color: ui.text }}>
                    {p}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 ? (
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-7" style={{ color: ui.text }}>
                    {section.bullets.map((b) => (
                      <li key={b.slice(0, 64)}>{b}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>
        </article>

        <nav className="mt-8 flex flex-wrap gap-x-4 gap-y-2 text-sm" style={{ color: ui.textMuted }}>
          <Link to={LEGAL_PATHS.organiserAgreement} className="underline-offset-2 hover:underline" style={{ color: ui.accent }}>
            Organiser Agreement
          </Link>
          <Link to={LEGAL_PATHS.terms} className="underline-offset-2 hover:underline" style={{ color: ui.accent }}>
            Terms
          </Link>
          <Link to={LEGAL_PATHS.privacy} className="underline-offset-2 hover:underline" style={{ color: ui.accent }}>
            Privacy Policy
          </Link>
          <Link to={LEGAL_PATHS.refund} className="underline-offset-2 hover:underline" style={{ color: ui.accent }}>
            Refund Policy
          </Link>
        </nav>
      </div>
    </div>
  );
};
