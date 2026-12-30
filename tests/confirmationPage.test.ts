// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';
import { Success } from '../src/pages/Success';

vi.mock('qrcode.react', () => ({ QRCodeCanvas: () => null }));
vi.mock('../src/themes/landingFonts', () => ({ loadLandingFont: () => {} }));
MotionGlobalConfig.skipAnimations = true;

const PASS = { id: '1', fullName: 'Test Reader', email: 'reader@example.test', qrToken: 'TEST', ticketName: 'General Admission' };
const PAID = {
  id: '7',
  eventId: '1',
  buyerEmail: 'reader@example.test',
  status: 'paid',
  totalAmount: 3750,
  tickets: [{ ticketId: '1', name: 'General Admission', quantity: 1, price: 3750 }],
  attendees: [PASS],
};
const FREE = { ...PAID, totalAmount: 0, tickets: [{ ...PAID.tickets[0], price: 0 }] };

const CONFIRMED: [string, object, string][] = [
  ['paid', PAID, 'LKR'],
  ['free', FREE, 'Free'],
  ['guest', { ...PAID, viewScope: 'attendee', tickets: [] }, 'is ready'],
];
const WAITING: [string, object, string][] = [
  ['bank transfer pending', { ...PAID, status: 'pending', paymentMethod: 'bank_transfer', attendees: [] }, 'Complete your payment'],
  ['approval pending', { ...FREE, status: 'pending', approvalStatus: 'pending', attendees: [] }, 'Request received'],
];

let root: Root;
let host: HTMLElement;

async function open(templateId: string, order: object): Promise<void> {
  const event = {
    id: '1',
    slug: 'event',
    title: 'Evening Talk',
    date: '2099-01-22T11:00:00.000Z',
    location: 'Town Hall',
    organizerName: 'Test Organizer',
    templateId,
    customization: {},
  };
  vi.spyOn(api, 'get').mockResolvedValue({ order, event });
  const page = createElement(Routes, null, createElement(Route, { path: '/orders/:orderId/success', element: createElement(Success) }));
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: ['/orders/7/success'] }, page));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('organizer line on the confirmation page', () => {
  it.each(CONFIRMED)('is left out for Literary Evening: %s', async (_, order, shown) => {
    await open('template-14', order);
    expect(host.textContent).toContain(shown);
    expect(host.textContent).not.toContain('Presented by');
    expect(host.querySelector('.confirm-event-name')?.nextElementSibling?.className).toBe('confirm-meta');
  });

  it.each(CONFIRMED)('stays for other themes: %s', async (_, order, shown) => {
    await open('template-2', order);
    expect(host.textContent).toContain(shown);
    expect(host.querySelector('.confirm-organizer')?.textContent).toBe('Presented by Test Organizer');
  });

  it.each(WAITING.flatMap((view) => ['template-14', 'template-2'].map((id) => [...view, id] as const)))(
    'is never part of the %s view',
    async (_, order, shown, templateId) => {
      await open(templateId, order);
      expect(host.textContent).toContain(shown);
      expect(host.textContent).not.toContain('Presented by');
    }
  );
});
