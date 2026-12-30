import type { CheckoutFieldDefinition, Ticket } from '../types';
import { normalizeCheckoutFields } from './checkoutFields';

export const TICKET_QUESTION_LABEL_MAX = 200;

/** Fixed copy: pass it through ticketWording() on event pages. */
export const APPROVAL_TICKET_NOTE = 'Approval required · booked on its own';

export function normalizeTicketQuestions(raw: unknown): CheckoutFieldDefinition[] {
  return normalizeCheckoutFields(raw, TICKET_QUESTION_LABEL_MAX);
}

export function ticketQuestionsError(questions: CheckoutFieldDefinition[]): string | null {
  for (const [index, question] of questions.entries()) {
    const label = question.label.trim();
    if (!label) return `Question ${index + 1} needs some text.`;
    const needsOptions = question.type === 'select' || question.type === 'radio';
    if (needsOptions && !question.options?.some((option) => option.label.trim())) {
      return `Add at least one option to “${label}”.`;
    }
  }
  return null;
}

/** Paid tickets have no approval or questions of their own. */
export function ticketRegistrationPayload(tier: {
  price: number;
  requiresApproval?: boolean;
  checkoutQuestions?: CheckoutFieldDefinition[];
}): { requiresApproval: boolean; checkoutQuestions: CheckoutFieldDefinition[] } {
  if (tier.price > 0) return { requiresApproval: false, checkoutQuestions: [] };
  return {
    requiresApproval: Boolean(tier.requiresApproval),
    checkoutQuestions: (tier.checkoutQuestions ?? []).map((question) => ({
      ...question,
      // The label is the answer, so options in any language stay distinct.
      options: question.options?.map((option) => ({ ...option, value: option.label.trim() })),
    })),
  };
}

/** A ticket that needs approval is ordered alone, so choosing one side clears the other. */
export function clearConflictingTickets(
  selected: Record<string, number>,
  ticketId: string,
  tickets: Ticket[]
): Record<string, number> {
  const needsApproval = new Set(tickets.filter((t) => t.requiresApproval).map((t) => t.id));
  if (needsApproval.has(ticketId)) return { [ticketId]: selected[ticketId] ?? 0 };
  return Object.fromEntries(Object.entries(selected).filter(([id]) => !needsApproval.has(id)));
}
