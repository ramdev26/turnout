import { describe, expect, it } from 'vitest';
import type { CheckoutFieldDefinition, Ticket } from '../src/types';
import { formatCustomFieldDisplayValue, humanizeCustomFieldKey, validateCustomFieldValues } from '../src/utils/checkoutFields';
import {
  clearConflictingTickets,
  normalizeTicketQuestions,
  ticketQuestionsError,
  ticketRegistrationPayload,
} from '../src/utils/ticketRegistration';

const question = (patch: Partial<CheckoutFieldDefinition>): CheckoutFieldDefinition => ({
  id: 'q1',
  key: 'tq_q1',
  label: 'Question',
  required: true,
  type: 'text',
  ...patch,
});

describe('choosing tickets', () => {
  const tickets = [
    { id: 'paid' },
    { id: 'free' },
    { id: 'approval', requiresApproval: true },
    { id: 'approval-2', requiresApproval: true },
  ] as Ticket[];

  it('keeps a ticket that needs approval on its own', () => {
    expect(clearConflictingTickets({ paid: 2, free: 1, approval: 1 }, 'approval', tickets)).toEqual({ approval: 1 });
    expect(clearConflictingTickets({ approval: 1 }, 'approval-2', tickets)).toEqual({ 'approval-2': 0 });
    expect(clearConflictingTickets({ approval: 1, free: 1 }, 'paid', tickets)).toEqual({ free: 1 });
  });

  it('still lets paid and instant free tickets be bought together', () => {
    expect(clearConflictingTickets({ paid: 2, free: 1 }, 'free', tickets)).toEqual({ paid: 2, free: 1 });
  });
});

describe('ticket questions', () => {
  it('never sends approval or questions for a paid ticket', () => {
    expect(
      ticketRegistrationPayload({ price: 500, requiresApproval: true, checkoutQuestions: [question({})] })
    ).toEqual({ requiresApproval: false, checkoutQuestions: [] });
  });

  it('keeps options that share a first letter or are not in English', () => {
    const options = ['Vegan', 'Vegetarian', 'සිංහල', 'தமிழ்'].map((label) => ({ id: label, label, value: 'v' }));
    const { checkoutQuestions } = ticketRegistrationPayload({
      price: 0,
      checkoutQuestions: [question({ type: 'select', options })],
    });
    expect(normalizeTicketQuestions(checkoutQuestions)[0].options?.map((o) => o.label)).toEqual([
      'Vegan',
      'Vegetarian',
      'සිංහල',
      'தமிழ்',
    ]);
  });

  it('points at the question that is not finished', () => {
    expect(ticketQuestionsError([question({}), question({ label: ' ' })])).toBe('Question 2 needs some text.');
    expect(ticketQuestionsError([question({ type: 'select', options: [{ id: 'a', label: '', value: '' }] })])).toBe(
      'Add at least one option to “Question”.'
    );
    expect(ticketQuestionsError([question({ type: 'yesno' })])).toBeNull();
  });

  it('checks and shows yes/no answers', () => {
    const field = question({ type: 'yesno', label: 'Are you a student?' });
    expect(validateCustomFieldValues([field], {})).toBe('Are you a student? is required.');
    expect(validateCustomFieldValues([field], { tq_q1: 'maybe' })).toBe('Please answer yes or no: Are you a student?');
    expect(validateCustomFieldValues([field], { tq_q1: 'yes' })).toBeNull();
    expect(formatCustomFieldDisplayValue(field, 'no')).toBe('No');
    expect(humanizeCustomFieldKey('tq_favourite_book')).toBe('Favourite Book');
  });
});
