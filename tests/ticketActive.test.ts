import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Account } from './helpers/api';
import { hasPhp } from './helpers/emails';

describe.skipIf(!hasPhp)('ticket tier on/off', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  let people = 0;

  const as = (who: Account | null, method: string, url: string, body?: unknown) =>
    api.call(method, url, body, who ? api.tokens[who] : undefined);
  const person = (name = `Guest ${++people}`) => ({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.test`,
    phone: '0771234567',
  });

  const createEvent = async (tickets: any[]) => {
    const created = await as('owner', 'POST', '/events', {
      title: 'Evening Talk',
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      templateId: 'template-14',
      tickets,
    });
    expect(created.status, created.text).toBe(201);
    const id = created.body.eventId as string;
    const list = await as('owner', 'GET', `/events/${id}/tickets?includeInactive=1`);
    return { id, tickets: list.body.tickets as any[] };
  };

  const order = (eventId: string, ticketId: string, who = person(), url = '/orders') =>
    as(null, 'POST', url, {
      eventId,
      buyerName: who.name,
      buyerEmail: who.email,
      buyerPhone: who.phone,
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId, quantity: 1 }],
      attendees: [{ ticketId, fullName: who.name, email: who.email, phone: who.phone, customFields: {} }],
    });

  beforeAll(async () => {
    api = await startApi();
  }, 60_000);
  afterAll(() => api?.stop());

  it('defaults new tiers to on and keeps price, quantity, questions and sales when toggled', async () => {
    const { id, tickets } = await createEvent([
      { name: 'Student Pass', price: 0, quantity: 8, requiresApproval: true, checkoutQuestions: [{ label: 'School', type: 'text', required: true }] },
      { name: 'Open House', price: 0, quantity: 8 },
      { name: 'Premium', price: 2500, quantity: 8 },
    ]);
    expect(tickets.every((ticket) => ticket.isActive === true)).toBe(true);

    const sold = await order(id, tickets[1].id);
    expect(sold.status, sold.text).toBe(201);

    const off = await as('owner', 'POST', `/events/${id}/tickets/${tickets[1].id}/active`, { isActive: false });
    expect(off.status, off.text).toBe(200);
    expect(off.body.ticket).toMatchObject({
      isActive: false,
      name: 'Open House',
      price: 0,
      quantity: 8,
      sold: 1,
    });

    const publicList = await as(null, 'GET', `/events/${id}/tickets`);
    expect(publicList.body.tickets.map((ticket: any) => ticket.name)).toEqual(['Student Pass', 'Premium']);

    const organizerList = await as('owner', 'GET', `/events/${id}/tickets?includeInactive=1`);
    expect(organizerList.body.tickets.find((ticket: any) => ticket.id === tickets[1].id)).toMatchObject({
      isActive: false,
      sold: 1,
    });

    const refused = await order(id, tickets[1].id);
    expect([refused.status, refused.body.error]).toEqual([400, 'ticket_inactive']);

    const approvalOff = await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}/active`, { isActive: false });
    expect(approvalOff.status, approvalOff.text).toBe(200);
    const approval = await order(id, tickets[0].id);
    expect([approval.status, approval.body.error]).toEqual([400, 'ticket_inactive']);

    const paid = await as(null, 'POST', '/payhere/initiate', {
      eventId: id,
      buyerName: 'Buyer',
      buyerEmail: 'paid.buyer@example.test',
      buyerPhone: '0771234567',
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId: tickets[2].id, quantity: 1 }],
      attendees: [{ ticketId: tickets[2].id, fullName: 'Buyer', email: 'paid.buyer@example.test', phone: '0771234567' }],
    });
    expect(paid.status).not.toBe(201);
    const paidOff = await as('owner', 'POST', `/events/${id}/tickets/${tickets[2].id}/active`, { isActive: false });
    expect(paidOff.status, paidOff.text).toBe(200);
    const paidRefused = await as(null, 'POST', '/payhere/initiate', {
      eventId: id,
      buyerName: 'Buyer',
      buyerEmail: 'paid.buyer2@example.test',
      buyerPhone: '0771234567',
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId: tickets[2].id, quantity: 1 }],
      attendees: [{ ticketId: tickets[2].id, fullName: 'Buyer', email: 'paid.buyer2@example.test', phone: '0771234567' }],
    });
    expect([paidRefused.status, paidRefused.body.error]).toEqual([400, 'ticket_inactive']);
    const orderRefused = await order(id, tickets[2].id);
    expect([orderRefused.status, orderRefused.body.error]).toEqual([400, 'ticket_inactive']);

    const attendees = await as('owner', 'GET', `/events/${id}/attendees`);
    expect(attendees.status, attendees.text).toBe(200);
    expect((attendees.body.attendees as any[]).some((row) => row.ticketId === tickets[1].id || row.ticketName === 'Open House')).toBe(true);

    const on = await as('owner', 'POST', `/events/${id}/tickets/${tickets[1].id}/active`, { isActive: true });
    expect(on.body.ticket).toMatchObject({ isActive: true, sold: 1, quantity: 8, price: 0 });
    const again = await order(id, tickets[1].id);
    expect(again.status, again.text).toBe(201);

    const approvalOn = await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}/active`, { isActive: true });
    expect(approvalOn.body.ticket.checkoutQuestions).toHaveLength(1);
    expect(approvalOn.body.ticket.requiresApproval).toBe(true);
  });

  it('hides every tier from buyers when all are off, and a stranger cannot toggle', async () => {
    const { id, tickets } = await createEvent([
      { name: 'Free', price: 0, quantity: 4 },
      { name: 'Paid', price: 1000, quantity: 4 },
    ]);
    for (const ticket of tickets) {
      const off = await as('owner', 'POST', `/events/${id}/tickets/${ticket.id}/active`, { isActive: false });
      expect(off.status, off.text).toBe(200);
    }
    expect((await as(null, 'GET', `/events/${id}/tickets`)).body.tickets).toEqual([]);
    const stranger = await as('stranger', 'POST', `/events/${id}/tickets/${tickets[0].id}/active`, { isActive: true });
    expect(stranger.status).toBe(403);
    const viewer = await as('viewer', 'POST', `/events/${id}/tickets/${tickets[0].id}/active`, { isActive: true });
    expect(viewer.status).toBe(403);
  });

  it('keeps an older save from turning a tier off, and copies the off state when duplicated', async () => {
    const { id, tickets } = await createEvent([{ name: 'Free', price: 0, quantity: 4 }]);
    await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}/active`, { isActive: false });
    const saved = await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}`, {
      name: 'Free',
      price: 0,
      quantity: 4,
    });
    expect(saved.body.ticket.isActive).toBe(false);

    const copy = await as('owner', 'POST', `/events/${id}/duplicate`);
    expect(copy.status, copy.text).toBe(201);
    const copied = await as('owner', 'GET', `/events/${copy.body.eventId}/tickets?includeInactive=1`);
    expect(copied.body.tickets[0].isActive).toBe(false);
  });

  it('treats tiers as on when the column is missing, and does not add it on a preview', async () => {
    const preview = await startApi({ VERCEL_ENV: 'preview' });
    try {
      const created = await preview.call('POST', '/events', {
        title: 'Preview Talk',
        description: 'A long enough description.',
        date: new Date(Date.now() + 30 * 86400_000).toISOString(),
        location: 'Town Hall',
        templateId: 'template-14',
        tickets: [{ name: 'Free', price: 0, quantity: 4 }],
      }, preview.tokens.owner);
      expect(created.status, created.text).toBe(201);
      const id = created.body.eventId as string;
      preview.dropTicketActiveColumn();
      const list = await preview.call('GET', `/events/${id}/tickets`);
      expect(list.status, list.text).toBe(200);
      expect(list.body.tickets).toHaveLength(1);
      expect(list.body.tickets[0].isActive).toBe(true);
      const ticketId = list.body.tickets[0].id;
      const toggle = await preview.call(
        'POST',
        `/events/${id}/tickets/${ticketId}/active`,
        { isActive: false },
        preview.tokens.owner
      );
      expect(toggle.status).toBe(503);
      const still = await preview.call('GET', `/events/${id}/tickets`);
      expect(still.body.tickets).toHaveLength(1);
    } finally {
      preview.stop();
    }
  });
});
