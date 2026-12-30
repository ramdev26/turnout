import { loadLandingFont } from '../themes/landingFonts';

export const LITERARY_TEMPLATE_ID = 'template-14';
const ORDER_PREFIX = 'turnout:literary-order:';

export function isLiteraryTemplate(templateId: string | null | undefined): boolean {
  return templateId === LITERARY_TEMPLATE_ID;
}

/** The layout has fixed fonts, whatever font pairing the event has saved. */
export function loadLiteraryFonts(): void {
  loadLandingFont('playfair', { italic: true, bodyItalic: true, weights: [400] });
}

/** Payment return pages only get an order id, so checkout leaves a note of the theme for them. */
export function rememberLiteraryOrder(orderId: string, templateId: string | null | undefined): void {
  if (!isLiteraryTemplate(templateId)) return;
  try {
    sessionStorage.setItem(`${ORDER_PREFIX}${orderId}`, '1');
  } catch {
    // Private mode or full storage: those pages fall back to the default look.
  }
}

export function isLiteraryOrder(orderId: string | null | undefined): boolean {
  if (!orderId) return false;
  try {
    return sessionStorage.getItem(`${ORDER_PREFIX}${orderId}`) === '1';
  } catch {
    return false;
  }
}
