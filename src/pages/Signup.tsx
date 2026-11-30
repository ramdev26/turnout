import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { api } from '../api/client';
import { AuthFlowLayout } from '../components/auth/AuthFlowLayout';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import { FlowAlert, FlowButton, FlowInput, FlowLabel } from '../components/flow/FlowPrimitives';
import { APP_FLOW_UI } from '../components/flow/FlowPrimitives';
import { useEmailDeliverability } from '../hooks/useEmailDeliverability';
import { LEGAL_PATHS, ORGANISER_AGREEMENT_VERSION } from '../legal/versions';

const schema = z.object({
  displayName: z.string().min(2, 'Name is required'),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  acceptedOrganizerAgreement: z
    .boolean()
    .refine((v) => v === true, {
      message: 'Please agree to the Organiser Agreement, Terms, Privacy Policy and Refund Policy.',
    }),
});

type FormValues = z.infer<typeof schema>;

function LegalLinks() {
  const ui = APP_FLOW_UI;
  const linkClass = 'font-semibold underline underline-offset-2 hover:opacity-90';
  const linkStyle = { color: ui.accent };
  return (
    <>
      <Link to={LEGAL_PATHS.organiserAgreement} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}>
        Organiser Agreement
      </Link>
      {', '}
      <Link to={LEGAL_PATHS.terms} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}>
        Terms
      </Link>
      {', '}
      <Link to={LEGAL_PATHS.privacy} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}>
        Privacy Policy
      </Link>
      {' and '}
      <Link to={LEGAL_PATHS.refund} target="_blank" rel="noreferrer" className={linkClass} style={linkStyle}>
        Refund Policy
      </Link>
    </>
  );
}

export const Signup: React.FC = () => {
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const ui = APP_FLOW_UI;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { acceptedOrganizerAgreement: false },
  });

  const emailValue = watch('email') || '';
  const acceptedAgreement = watch('acceptedOrganizerAgreement') === true;
  const emailCheck = useEmailDeliverability(emailValue);

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    const check = await emailCheck.recheck(values.email);
    if (check && !check.deliverable) {
      setServerError(check.message || 'This email does not look deliverable.');
      return;
    }
    try {
      const res = await api.post<{
        ok?: boolean;
        requiresEmailVerification?: boolean;
        email?: string;
        message?: string;
        error?: string;
      }>('/api/auth/register', {
        displayName: values.displayName,
        email: values.email,
        password: values.password,
        acceptedOrganizerAgreement: true,
        organizerAgreementVersion: ORGANISER_AGREEMENT_VERSION,
      });

      if (res.requiresEmailVerification || res.ok) {
        const email = encodeURIComponent((res.email || values.email).trim().toLowerCase());
        navigate(`/verify-email?email=${email}`, { replace: true });
        return;
      }
      setServerError(res.message || res.error || 'Signup failed');
    } catch (e: unknown) {
      const err = e as { message?: string; error?: string; suggestedEmail?: string };
      if (err?.suggestedEmail) {
        setServerError(err.message || `Did you mean ${err.suggestedEmail}?`);
      } else {
        setServerError(err?.message || err?.error || 'Signup failed');
      }
    }
  };

  return (
    <AuthFlowLayout title="Create organizer account" subtitle="Launch and manage events with one dashboard.">
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <FlowLabel>Display name</FlowLabel>
          <FlowInput {...register('displayName')} placeholder="Your name" />
          {errors.displayName?.message && <span className="text-xs text-red-600">{errors.displayName.message}</span>}
        </label>
        <label className="flex flex-col gap-1.5">
          <FlowLabel>Email</FlowLabel>
          <FlowInput {...register('email')} type="email" autoComplete="email" placeholder="you@example.com" />
          {errors.email?.message && <span className="text-xs text-red-600">{errors.email.message}</span>}
          {emailCheck.checking && (
            <span className="text-xs" style={{ color: ui.textMuted }}>
              Checking email…
            </span>
          )}
          {!emailCheck.checking && emailCheck.message && (
            <span className="text-xs text-red-600">{emailCheck.message}</span>
          )}
          {!emailCheck.checking && emailCheck.suggestedEmail ? (
            <button
              type="button"
              className="self-start text-xs font-semibold underline-offset-2 hover:underline"
              style={{ color: ui.accent }}
              onClick={() => {
                setValue('email', emailCheck.suggestedEmail!, { shouldValidate: true, shouldDirty: true });
                setServerError(null);
              }}
            >
              Use {emailCheck.suggestedEmail}
            </button>
          ) : null}
        </label>
        <label className="flex flex-col gap-1.5">
          <FlowLabel>Password</FlowLabel>
          <FlowInput {...register('password')} type="password" autoComplete="new-password" />
          {errors.password?.message && <span className="text-xs text-red-600">{errors.password.message}</span>}
        </label>

        <label className="flex items-start gap-3 rounded-xl border px-3 py-3" style={{ borderColor: ui.borderColor }}>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 rounded border"
            {...register('acceptedOrganizerAgreement')}
          />
          <span className="text-sm leading-6" style={{ color: ui.text }}>
            I have read and agree to the Turnout <LegalLinks />.
          </span>
        </label>
        {errors.acceptedOrganizerAgreement?.message && (
          <span className="text-xs text-red-600">{errors.acceptedOrganizerAgreement.message}</span>
        )}

        {serverError && <FlowAlert variant="error">{serverError}</FlowAlert>}
        <FlowButton
          type="submit"
          disabled={isSubmitting || emailCheck.checking || (!emailCheck.deliverable && !!emailValue)}
          className="mt-2 h-11 w-full"
        >
          {isSubmitting ? 'Creating...' : 'Create account'}
        </FlowButton>
      </form>

      <GoogleSignInButton
        role="organizer"
        label="Or sign up with Google"
        disabled={isSubmitting || !acceptedAgreement}
        requireOrganizerAgreement
        organizerAgreementAccepted={acceptedAgreement}
        extraBody={{
          acceptedOrganizerAgreement: true,
          organizerAgreementVersion: ORGANISER_AGREEMENT_VERSION,
        }}
        onBlocked={() => {
          setServerError('Please agree to the Organiser Agreement, Terms, Privacy Policy and Refund Policy before continuing with Google.');
        }}
        onSuccess={() => {
          navigate('/dashboard', { replace: true });
        }}
      />

      <p className="mt-6 text-center text-sm sm:text-left" style={{ color: ui.textMuted }}>
        Already have an account?{' '}
        <Link to="/login" className="font-semibold" style={{ color: ui.accent }}>
          Sign in
        </Link>
      </p>
    </AuthFlowLayout>
  );
};
