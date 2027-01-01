import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApi, type Account } from './helpers/api';
import { hasPhp } from './helpers/emails';

const md5 = (value: string) => createHash('md5').update(value).digest('hex').toUpperCase();

describe.skipIf(!hasPhp)('organizer mark pending order paid', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  let people = 0;

  const as = (who: Account | null, method: string, url: string, body?: unknown) =>
    api.call(method, url, body, who ? api.tokens[who] : undefined);
  const person = (name = `Guest ${++people}`) => ({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.test`,
    phone: '0771234567',
  });

  const createEvent = async () => {
    const created = await as('owner', 'POST', '/events', {
      title: 'Evening Talk',
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      templateId: 'template-14',
      tickets: [{ name: 'General Admission', price: 3750, quantity: 20 }],
    });
    expect(created.status, created.text).toBe(201);
    const id = created.body.eventId as string;
    const list = await as(null, 'GET', `/events/${id}/tickets`);
    return { id, tickets: list.body.tickets as Array<{ id: string }> };
  };

  const startPendingPayhere = async (eventId: string, ticketId: string, who = person()) => {
    const started = await as(null, 'POST', '/payhere/initiate', {
      eventId,
      buyerName: who.name,
      buyerEmail: who.email,
      buyerPhone: who.phone,
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId, quantity: 1 }],
      attendees: [{ ticketId, fullName: who.name, email: who.email, phone: who.phone, customFields: {} }],
    });
    expect(started.status, started.text).toBe(200);
    return { ...who, orderId: started.body.orderId as string, token: started.body.accessToken as string };
  };

  const orderStatus = async (orderId: string, token: string) =>
    (await as(null, 'GET', `/orders/${orderId}?token=${encodeURIComponent(token)}`)).body.order;

  beforeAll(async () => {
    api = await startApi();
  }, 60_000);
  afterAll(() => api?.stop());
  beforeEach(() => api.clearMessages());

  it('does not send the ticket email while a PayHere order is still pending', async () => {
    const { id, tickets } = await createEvent();
    const pending = await startPendingPayhere(id, tickets[0].id);
    expect((await orderStatus(pending.orderId, pending.token)).status).toBe('pending');
    expect(api.mails()).toEqual([]);
  });

  it('marks one pending order paid and then sends the ticket email', async () => {
    const { id, tickets } = await createEvent();
    const pending = await startPendingPayhere(id, tickets[0].id);
    expect(api.mails()).toEqual([]);

    const marked = await as('owner', 'POST', `/orders/${pending.orderId}/mark-paid`, {});
    expect(marked.status, marked.text).toBe(200);
    expect(marked.body).toMatchObject({ ok: true, orderId: pending.orderId, status: 'paid' });

    const paid = await orderStatus(pending.orderId, pending.token);
    expect(paid.status).toBe('paid');
    expect(paid.attendees?.length).toBe(1);
    expect(api.mails().map((mail) => mail.to).sort()).toEqual([pending.email, 'owner@example.test'].sort());
    expect(api.mails().some((mail) => mail.to === pending.email && /ticket|pass/i.test(mail.subject + mail.html))).toBe(true);
  });

  it('refuses to mark an order that is not pending and does not send another ticket email', async () => {
    const { id, tickets } = await createEvent();
    const pending = await startPendingPayhere(id, tickets[0].id);
    expect((await as('owner', 'POST', `/orders/${pending.orderId}/mark-paid`, {})).status).toBe(200);
    const mailed = api.mails().length;
    expect(mailed).toBeGreaterThan(0);

    const again = await as('owner', 'POST', `/orders/${pending.orderId}/mark-paid`, {});
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('order_not_pending');
    expect(api.mails()).toHaveLength(mailed);
    expect((await orderStatus(pending.orderId, pending.token)).status).toBe('paid');
  });

  it('refuses a failed order and a bank transfer, and does not email either buyer', async () => {
    const { id, tickets } = await createEvent();
    const pending = await startPendingPayhere(id, tickets[0].id);
    const notify = await as(null, 'POST', '/payhere/notify', new URLSearchParams({
      merchant_id: 'TEST',
      order_id: pending.orderId,
      payment_id: 'fail-1',
      payhere_amount: '3750.00',
      payhere_currency: 'LKR',
      status_code: '-2',
      md5sig: md5(`TEST${pending.orderId}3750.00LKR-2${md5('secret')}`),
    }));
    expect([notify.status, notify.text]).toEqual([200, 'ok']);
    expect((await orderStatus(pending.orderId, pending.token)).status).toBe('failed');

    const failed = await as('owner', 'POST', `/orders/${pending.orderId}/mark-paid`, {});
    expect(failed.status).toBe(400);
    expect(failed.body.error).toBe('order_not_pending');
    expect(api.mails()).toEqual([]);

    const profile = await as('owner', 'POST', '/me/organizer-profile', {
      organizationName: 'Org',
      bankAccountHolderName: 'Org',
      bankName: 'Bank',
      bankBranch: 'Main',
      bankAccountNumber: '123456',
    });
    expect(profile.status, profile.text).toBe(200);
    const bankEvent = await as('owner', 'POST', '/events', {
      title: 'Bank Night',
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      tickets: [{ name: 'General Admission', price: 500, quantity: 10 }],
      customization: { allowBankTransfer: true },
    });
    expect(bankEvent.status, bankEvent.text).toBe(201);
    const bankTickets = (await as(null, 'GET', `/events/${bankEvent.body.eventId}/tickets`)).body.tickets;
    const who = person('Bank Buyer');
    const placed = await as(null, 'POST', '/orders/bank-transfer', {
      eventId: bankEvent.body.eventId,
      buyerName: who.name,
      buyerEmail: who.email,
      buyerPhone: who.phone,
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId: bankTickets[0].id, quantity: 1 }],
      attendees: [{ ticketId: bankTickets[0].id, fullName: who.name, email: who.email, phone: who.phone, customFields: {} }],
    });
    expect(placed.status, placed.text).toBe(201);

    const before = api.mails().length;
    const bank = await as('owner', 'POST', `/orders/${placed.body.orderId}/mark-paid`, {});
    expect(bank.status).toBe(400);
    expect(bank.body.error).toBe('not_payhere_order');
    expect(api.mails()).toHaveLength(before);
    const stillPending = await as(null, 'GET', `/orders/${placed.body.orderId}?token=${encodeURIComponent(placed.body.accessToken)}`);
    expect(stillPending.body.order.status).toBe('pending');
  });

  it('lets an editor mark a pending order paid and refuses a viewer', async () => {
    const { id, tickets } = await createEvent();
    const pending = await startPendingPayhere(id, tickets[0].id);

    const viewer = await as('viewer', 'POST', `/orders/${pending.orderId}/mark-paid`, {});
    expect(viewer.status).toBe(403);
    expect((await orderStatus(pending.orderId, pending.token)).status).toBe('pending');
    expect(api.mails()).toEqual([]);

    const editor = await as('editor', 'POST', `/orders/${pending.orderId}/mark-paid`, {});
    expect(editor.status, editor.text).toBe(200);
    expect((await orderStatus(pending.orderId, pending.token)).status).toBe('paid');
    expect(api.mails().some((mail) => mail.to === pending.email)).toBe(true);
  });
});
