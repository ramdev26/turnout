import React from 'react';
import type { CheckoutFieldDefinition } from '../../types';
import type { CreateThemeUI } from '../../themes/flowUi';
import { cardMutedStyleFor, cardStyleFor, fieldClassFor, fieldStyleFor } from '../../themes/flowUi';
import { CheckoutFieldsEditor } from './CheckoutFieldsEditor';

export type TicketRegistrationValues = {
  requiresApproval: boolean;
  checkoutQuestions: CheckoutFieldDefinition[];
};

type Props = {
  values: TicketRegistrationValues;
  onChange: (patch: Partial<TicketRegistrationValues>) => void;
  ui: CreateThemeUI;
  idPrefix: string;
};

/** Approval and questions for one free ticket. */
export function TicketRegistrationFields({ values, onChange, ui, idPrefix }: Props) {
  const toggleId = `${idPrefix}-approval`;

  return (
    <div className="mt-3 rounded-xl border p-3" style={cardMutedStyleFor(ui)}>
      <label htmlFor={toggleId} className="flex cursor-pointer items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold" style={{ color: ui.text }}>
            Approve registrations first
          </p>
          <p className="mt-0.5 text-xs" style={{ color: ui.textSubtle }}>
            {values.requiresApproval
              ? 'People send a request. Their ticket and QR code go out by email and SMS only after you approve it.'
              : 'Off: the ticket is sent as soon as someone registers.'}
          </p>
        </div>
        <input
          id={toggleId}
          type="checkbox"
          checked={values.requiresApproval}
          onChange={(e) => onChange({ requiresApproval: e.target.checked })}
          className="mt-1 h-4 w-4 rounded border-neutral-300"
        />
      </label>

      <div className="mt-4 border-t pt-4" style={{ borderColor: ui.borderColor }}>
        <p className="text-sm font-semibold" style={{ color: ui.text }}>
          Questions for this ticket
        </p>
        <p className="mb-3 mt-0.5 text-xs" style={{ color: ui.textSubtle }}>
          Only asked when someone picks this free ticket.
        </p>
        <CheckoutFieldsEditor
          forTicket
          fields={values.checkoutQuestions}
          onChange={(checkoutQuestions) => onChange({ checkoutQuestions })}
          ui={ui}
          fieldClass={fieldClassFor(ui)}
          fieldStyle={fieldStyleFor(ui)}
          cardMutedStyle={cardStyleFor(ui)}
        />
      </div>
    </div>
  );
}
