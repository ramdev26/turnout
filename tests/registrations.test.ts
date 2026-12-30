import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApi, type Account } from './helpers/api';
import { hasPhp } from './helpers/emails';

const questions = [
  { label: 'Which school are you from?', type: 'text', required: true },
  { label: 'Why do you want to attend?', type: 'textarea', required: false },
  {
    label: 'Grade',
    type: 'select',
    required: true,
    options: [{ label: 'Grade 12', value: 'g12' }, { label: 'Grade 13', value: 'g13' }],
  },
  { label: 'Have you attended before?', type: 'yesno', required: true },
];
const answers = { tq_which_school_are_you_from: 'Visakha Vidyalaya', tq_grade: 'g12', tq_have_you_attended_before: 'no' };
const md5 = (value: string) => createHash('md5').update(value).digest('hex').toUpperCase();

describe.skipIf(!hasPhp)('free ticket registrations', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  let people = 0;

  const as = (who: Account | null, method: string, url: string, body?: unknown) =>
    api.call(method, url, body, who ? api.tokens[who] : undefined);
  const person = (name = `Guest ${++people}`) => ({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.test`,
    phone: '0771234567',
  });

  const createEvent = async (tickets: any[], customization: Record<string, unknown> = {}) => {
    const created = await as('owner', 'POST', '/events', {
      title: 'Evening Talk',
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      templateId: 'template-14',
      tickets,
      customization,
    });
    expect(created.status, created.text).toBe(201);
    const id = created.body.eventId as string;
    const list = await as(null, 'GET', `/events/${id}/tickets`);
    return { id, tickets: list.body.tickets as any[] };
  };
  const mixedEvent = (quantity = 10) =>
    createEvent([
      { name: 'Student Pass', price: 0, quantity, requiresApproval: true, checkoutQuestions: questions },
      { name: 'Premium', price: 3750, quantity: 10 },
      { name: 'Open House', price: 0, quantity: 10 },
    ]);

  const order = (eventId: string, ticketId: string, who = person(), overrides: Record<string, unknown> = {}, url = '/orders') =>
    as(null, 'POST', url, {
      eventId,
      buyerName: who.name,
      buyerEmail: who.email,
      buyerPhone: who.phone,
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [{ ticketId, quantity: 1 }],
      attendees: [{ ticketId, fullName: who.name, email: who.email, phone: who.phone, customFields: answers }],
      ...overrides,
    });
  const request = async (eventId: string, ticketId: string, who = person()) => {
    const res = await order(eventId, ticketId, who);
    expect(res.status, res.text).toBe(201);
    expect(res.body.approvalStatus).toBe('pending');
    return { ...who, orderId: res.body.orderId as string, token: res.body.accessToken as string };
  };
  const registrations = async (eventId: string, status: string) =>
    (await as('owner', 'GET', `/events/${eventId}/registrations?status=${status}`)).body;
  const sold = async (eventId: string, ticketId: string) =>
    (await as(null, 'GET', `/events/${eventId}/tickets`)).body.tickets.find((t: any) => t.id === ticketId).sold;

  beforeAll(async () => {
    api = await startApi();
  }, 60_000);
  afterAll(() => api?.stop());
  beforeEach(() => {
    api.failMail(false);
    api.fail.sms = false;
    api.clearMessages();
  });

  describe('ticket setup', () => {
    it('saves approval and ordered questions on a free tier next to paid tiers', async () => {
      const { tickets } = await mixedEvent();
      expect(tickets.map((t) => [t.name, t.price, t.requiresApproval, t.checkoutQuestions.length])).toEqual([
        ['Student Pass', 0, true, 4],
        ['Premium', 3750, false, 0],
        ['Open House', 0, false, 0],
      ]);
      expect(tickets[0].checkoutQuestions.map((q: any) => [q.key, q.type, q.required])).toEqual([
        ['tq_which_school_are_you_from', 'text', true],
        ['tq_why_do_you_want_to_attend', 'textarea', false],
        ['tq_grade', 'select', true],
        ['tq_have_you_attended_before', 'yesno', true],
      ]);
    });

    it('keeps a question’s key when it is renamed and moved', async () => {
      const { id, tickets } = await mixedEvent();
      const [school, why, grade] = tickets[0].checkoutQuestions;
      const saved = await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}`, {
        ...tickets[0],
        checkoutQuestions: [grade, { ...school, label: 'School name' }, why],
      });
      expect(saved.body.ticket.checkoutQuestions.map((q: any) => [q.key, q.label])).toEqual([
        ['tq_grade', 'Grade'],
        ['tq_which_school_are_you_from', 'School name'],
        ['tq_why_do_you_want_to_attend', 'Why do you want to attend?'],
      ]);
    });

    it('keeps saved settings when an older page saves the ticket without them', async () => {
      const { id, tickets } = await mixedEvent();
      const { requiresApproval, checkoutQuestions, ...older } = tickets[0];
      const saved = await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}`, older);
      expect(saved.body.ticket).toMatchObject({ requiresApproval: true });
      expect(saved.body.ticket.checkoutQuestions).toHaveLength(4);
    });

    it('refuses approval and questions on a paid tier', async () => {
      const { id, tickets } = await mixedEvent();
      const paid = { name: 'Paid', price: 100, quantity: 5 };
      const approval = await as('owner', 'POST', `/events/${id}/tickets`, { ...paid, requiresApproval: true });
      expect([approval.status, approval.body.error]).toEqual([400, 'approval_requires_free_tier']);
      const asked = await as('owner', 'POST', `/events/${id}/tickets`, { ...paid, checkoutQuestions: questions });
      expect([asked.status, asked.body.error]).toEqual([400, 'questions_require_free_tier']);
      expect((await as(null, 'GET', `/events/${id}/tickets`)).body.tickets).toHaveLength(tickets.length);
    });

    it('refuses a choice question without options', async () => {
      const { id } = await mixedEvent();
      const res = await as('owner', 'POST', `/events/${id}/tickets`, {
        name: 'Free', price: 0, quantity: 5, checkoutQuestions: [{ label: 'Pick', type: 'select', required: true, options: [] }],
      });
      expect([res.status, res.body.error]).toEqual([400, 'invalid_ticket_question']);
    });

    it('copies the settings when an event is duplicated', async () => {
      const { id } = await mixedEvent();
      const copy = await as('owner', 'POST', `/events/${id}/duplicate`);
      const list = await as('owner', 'GET', `/events/${copy.body.eventId}/tickets`);
      expect(list.body.tickets[0]).toMatchObject({ requiresApproval: true });
      expect(list.body.tickets[0].checkoutQuestions).toHaveLength(4);
    });

    it('will not delete a tier while requests are waiting', async () => {
      const { id, tickets } = await mixedEvent();
      const waiting = await request(id, tickets[0].id);
      const url = `/events/${id}/tickets/${tickets[0].id}/delete`;
      expect((await as('owner', 'POST', url)).body.error).toBe('ticket_has_requests');
      await as('owner', 'POST', `/orders/${waiting.orderId}/reject-registration`);
      expect((await as('owner', 'POST', url)).status).toBe(200);
    });
  });

  describe('registering', () => {
    it.each([
      ['a missing required answer', { tq_grade: 'g12', tq_have_you_attended_before: 'no' }, 'missing_custom_field'],
      ['an option that does not exist', { ...answers, tq_grade: 'g99' }, 'invalid_custom_field'],
      ['a yes/no answer that is neither', { ...answers, tq_have_you_attended_before: 'maybe' }, 'invalid_custom_field'],
      ['an answer that is not text', { ...answers, tq_which_school_are_you_from: ['x'] }, 'missing_custom_field'],
      ['an answer that is too long', { ...answers, tq_which_school_are_you_from: 'x'.repeat(201) }, 'invalid_custom_field'],
      ['no answers', undefined, 'missing_custom_field'],
    ])('refuses %s', async (_name, customFields, error) => {
      const { id, tickets } = await mixedEvent();
      const who = person();
      const res = await order(id, tickets[0].id, who, {
        attendees: [{ ticketId: tickets[0].id, fullName: who.name, email: who.email, customFields }],
      });
      expect([res.status, res.body.error]).toEqual([400, error]);
      expect((await registrations(id, 'pending')).counts.pending).toBe(0);
    });

    it('needs a mobile number, because the ticket is sent by SMS', async () => {
      const { id, tickets } = await mixedEvent();
      const res = await order(id, tickets[0].id, { ...person(), phone: '12' });
      expect([res.status, res.body.error]).toEqual([400, 'invalid_buyer_phone']);
    });

    it('gives out no ticket by any route while the request is waiting', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id, { name: 'Buyer', email: 'buyer@example.test', phone: '0771234567' });

      const page = await as(null, 'GET', `/orders/${r.orderId}?token=${encodeURIComponent(r.token)}`);
      expect(page.body.order).toMatchObject({ status: 'pending', approvalStatus: 'pending', attendees: [] });
      expect(page.text).not.toContain('qrToken');

      const mine = await as('buyer', 'GET', '/me/orders');
      expect(mine.body.orders[0]).toMatchObject({ id: r.orderId, approvalStatus: 'pending', attendees: [] });

      expect((await as('owner', 'GET', `/orders/${r.orderId}/ticket-link`)).status).toBe(400);
      expect((await as('owner', 'GET', `/events/${id}/attendees`)).body.attendees).toEqual([]);
      expect((await as('owner', 'GET', `/events/${id}/attendees.csv`)).text).not.toContain('buyer@example.test');
      expect(await sold(id, tickets[0].id)).toBe(0);
      expect(api.mails()).toEqual([]);
      expect(api.sms).toEqual([]);
    });

    it('cannot be turned into a ticket through a payment or bank transfer', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const checkout = await as(null, 'GET', `/payhere/checkout/${r.orderId}?token=${encodeURIComponent(r.token)}`);
      expect(checkout.body.error).toBe('order_not_pending');
      expect((await as('owner', 'POST', `/orders/${r.orderId}/confirm-bank-transfer`)).status).toBe(400);

      const notify = await as(null, 'POST', '/payhere/notify', new URLSearchParams({
        merchant_id: 'TEST', order_id: r.orderId, payment_id: '1', payhere_amount: '0.00', payhere_currency: 'LKR',
        status_code: '2', md5sig: md5(`TEST${r.orderId}0.00LKR2${md5('secret')}`),
      }));
      expect(notify.status).toBe(500);
      const page = await as(null, 'GET', `/orders/${r.orderId}?token=${encodeURIComponent(r.token)}`);
      expect(page.body.order).toMatchObject({ status: 'pending', approvalStatus: 'pending', attendees: [] });
    });

    it('must be requested on its own, on every checkout endpoint', async () => {
      const { id, tickets } = await mixedEvent();
      const who = person();
      const both = {
        tickets: [{ ticketId: tickets[0].id, quantity: 1 }, { ticketId: tickets[1].id, quantity: 1 }],
        attendees: [0, 1].map((i) => ({ ticketId: tickets[i].id, fullName: who.name, email: who.email, customFields: answers })),
      };
      for (const url of ['/orders', '/payhere/initiate']) {
        const res = await order(id, tickets[0].id, who, both, url);
        expect([url, res.status, res.body.error]).toEqual([url, 400, 'approval_ticket_alone']);
      }
      const alone = await order(id, tickets[0].id, who, {}, '/payhere/initiate');
      expect(alone.body.error).toBe('approval_required');
    });

    it('refuses a second request from the same person, but allows one after a rejection', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const again = await order(id, tickets[0].id, { ...r, email: r.email.toUpperCase() });
      expect([again.status, again.body.error]).toEqual([409, 'registration_already_pending']);

      await as('owner', 'POST', `/orders/${r.orderId}/reject-registration`);
      const retry = await request(id, tickets[0].id, r);
      await as('owner', 'POST', `/orders/${retry.orderId}/approve-registration`);
      const third = await order(id, tickets[0].id, r);
      expect([third.status, third.body.error]).toEqual([409, 'registration_already_approved']);
    });

    it('accepts only one of several identical requests sent together', async () => {
      const { id, tickets } = await mixedEvent();
      const who = person();
      const results = await Promise.all([1, 2, 3, 4].map(() => order(id, tickets[0].id, who)));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    });

    it('ignores a coupon and does not use it up', async () => {
      const { id, tickets } = await mixedEvent();
      const made = await as('owner', 'POST', `/events/${id}/coupons`, {
        code: 'HALF', discountType: 'percent', discountValue: 50, percentOff: 50, maxUses: 1,
      });
      expect(made.status, made.text).toBeLessThan(300);
      const res = await order(id, tickets[0].id, person(), { couponCode: 'HALF' });
      expect(res.status).toBe(201);
      const coupons = await as('owner', 'GET', `/events/${id}/coupons`);
      expect(coupons.body.coupons[0].usedCount).toBe(0);
    });
  });

  describe('reviewing', () => {
    it('lists requests with their answers and filters by decision', async () => {
      const { id, tickets } = await mixedEvent();
      const [a, b, c] = [await request(id, tickets[0].id), await request(id, tickets[0].id), await request(id, tickets[0].id)];
      await as('owner', 'POST', `/orders/${a.orderId}/approve-registration`);
      await as('owner', 'POST', `/orders/${b.orderId}/reject-registration`);

      const pending = await registrations(id, 'pending');
      expect(pending.counts).toEqual({ pending: 1, approved: 1, rejected: 1 });
      expect(pending.registrations.map((r: any) => r.id)).toEqual([c.orderId]);
      expect(pending.registrations[0].attendees[0].answers.map((x: any) => [x.label, x.answer])).toEqual([
        ['Which school are you from?', 'Visakha Vidyalaya'],
        ['Why do you want to attend?', null],
        ['Grade', 'Grade 12'],
        ['Have you attended before?', 'No'],
      ]);
      expect((await registrations(id, 'approved')).registrations.map((r: any) => r.id)).toEqual([a.orderId]);
      expect((await registrations(id, 'rejected')).registrations.map((r: any) => r.id)).toEqual([b.orderId]);
    });

    it('shows the questions as they were asked, and can still approve, after they change', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}`, {
        ...tickets[0], checkoutQuestions: [{ label: 'New question', type: 'text', required: true }],
      });
      expect((await registrations(id, 'pending')).registrations[0].attendees[0].answers[0].label).toBe('Which school are you from?');
      expect((await as('owner', 'POST', `/orders/${r.orderId}/approve-registration`)).status).toBe(200);
      const list = await as('owner', 'GET', `/events/${id}/attendees`);
      expect(list.body.attendees[0].customFields).toEqual(answers);
    });

    it('lets only the event’s own team decide', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const list = `/events/${id}/registrations`;
      expect((await as(null, 'GET', list)).status).toBe(401);
      expect((await as('buyer', 'GET', list)).status).toBe(403);
      expect((await as('stranger', 'GET', list)).status).toBe(403);
      expect(await as('viewer', 'GET', list)).toMatchObject({ status: 200, body: { canDecide: false } });
      expect((await as('editor', 'GET', list)).body.canDecide).toBe(true);
      for (const action of ['approve', 'reject']) {
        const url = `/orders/${r.orderId}/${action}-registration`;
        expect((await as(null, 'POST', url)).status).toBe(401);
        expect((await as(null, 'POST', `${url}?token=${encodeURIComponent(r.token)}`)).status).toBe(401);
        for (const who of ['buyer', 'stranger', 'viewer'] as const) {
          expect([who, (await as(who, 'POST', url)).status]).toEqual([who, 403]);
        }
      }
      expect((await registrations(id, 'pending')).counts.pending).toBe(1);
      expect((await as('editor', 'POST', `/orders/${r.orderId}/approve-registration`)).status).toBe(200);
    });

    it('cannot decide an ordinary order', async () => {
      const { id, tickets } = await mixedEvent();
      const free = await order(id, tickets[2].id);
      expect((await as('owner', 'POST', `/orders/${free.body.orderId}/reject-registration`)).status).toBe(404);
    });
  });

  describe('approving', () => {
    it('issues the ticket, sends it by email and SMS, and lets the person check in', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const res = await as('owner', 'POST', `/orders/${r.orderId}/approve-registration`);
      expect(res.body).toMatchObject({ issued: true, email: 'sent', sms: 'sent', registration: { approvalStatus: 'approved' } });

      const page = await as(null, 'GET', `/orders/${r.orderId}?token=${encodeURIComponent(r.token)}`);
      expect(page.body.order).toMatchObject({ status: 'paid', approvalStatus: 'approved' });
      const [ticket] = page.body.order.attendees;
      expect(ticket.qrToken).toMatch(/^[a-f0-9]{32}$/);
      expect(await sold(id, tickets[0].id)).toBe(1);

      const mails = api.mails();
      expect(mails.map((m) => m.to)).toEqual([r.email]);
      expect(mails[0].subject).toContain('You’re approved');
      expect(mails[0].html).toContain(ticket.qrToken);
      expect(mails[0].html).toContain(`/orders/${r.orderId}/success`);
      expect(api.sms).toHaveLength(1);
      expect(api.sms[0].contact).toBe('+94771234567');
      expect(api.sms[0].message).toContain('has been approved');
      expect(api.sms[0].message).toContain('/t/');
      expect(api.sms[0].message).not.toContain('Total');

      const checkin = await as('owner', 'POST', `/events/${id}/checkin`, { qrToken: ticket.qrToken });
      expect(checkin.status, checkin.text).toBe(200);
      const csv = (await as('owner', 'GET', `/events/${id}/attendees.csv`)).text;
      expect(csv).toContain('Which school are you from?');
      expect(csv).toContain('Visakha Vidyalaya');
    });

    it('emails each ticket holder their own ticket', async () => {
      const { id, tickets } = await mixedEvent();
      const [a, b] = [person(), person()];
      const res = await order(id, tickets[0].id, a, {
        tickets: [{ ticketId: tickets[0].id, quantity: 2 }],
        attendees: [a, b].map((p) => ({ ticketId: tickets[0].id, fullName: p.name, email: p.email, customFields: answers })),
      });
      await as('owner', 'POST', `/orders/${res.body.orderId}/approve-registration`);
      expect(api.mails().map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
      expect(await sold(id, tickets[0].id)).toBe(2);
    });

    it('issues and sends once when clicked several times at the same moment', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map(() => as('owner', 'POST', `/orders/${r.orderId}/approve-registration`))
      );
      expect(results.map((x) => x.status)).toEqual([200, 200, 200, 200, 200]);
      expect(results.filter((x) => x.body.issued)).toHaveLength(1);
      await as('owner', 'POST', `/orders/${r.orderId}/approve-registration`);
      expect((await as('owner', 'GET', `/events/${id}/attendees`)).body.attendees).toHaveLength(1);
      expect(await sold(id, tickets[0].id)).toBe(1);
      expect(api.mails()).toHaveLength(1);
      expect(api.sms).toHaveLength(1);
    });

    it('retries only the message that failed', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const url = `/orders/${r.orderId}/approve-registration`;
      api.failMail(true);
      expect((await as('owner', 'POST', url)).body).toMatchObject({
        issued: true, email: 'failed', sms: 'sent', registration: { emailSent: false, smsSent: true },
      });
      api.failMail(false);
      expect((await as('owner', 'POST', url)).body).toMatchObject({ issued: false, email: 'sent', sms: 'already_sent' });
      expect((await as('owner', 'POST', url)).body).toMatchObject({ email: 'already_sent', sms: 'already_sent' });
      expect([api.mails().length, api.sms.length]).toEqual([1, 1]);

      const s = await request(id, tickets[0].id);
      api.clearMessages();
      api.fail.sms = true;
      const failed = await as('owner', 'POST', `/orders/${s.orderId}/approve-registration`);
      expect(failed.body).toMatchObject({ email: 'sent', sms: 'failed', registration: { emailSent: true, smsSent: false } });
      api.fail.sms = false;
      const retried = await as('owner', 'POST', `/orders/${s.orderId}/approve-registration`);
      expect(retried.body).toMatchObject({ email: 'already_sent', sms: 'sent' });
      expect([api.mails().length, api.sms.length]).toEqual([1, 1]);
    });

    it('never goes over capacity, even when requests are approved together', async () => {
      const { id, tickets } = await mixedEvent(2);
      const waiting = [];
      for (let i = 0; i < 5; i++) waiting.push(await request(id, tickets[0].id));
      const results = await Promise.all(
        waiting.map((r) => as('owner', 'POST', `/orders/${r.orderId}/approve-registration`))
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 409, 409, 409]);
      expect(results.find((r) => r.status === 409)?.body.error).toBe('ticket_full');
      expect(await sold(id, tickets[0].id)).toBe(2);
      expect((await as('owner', 'GET', `/events/${id}/attendees`)).body.attendees).toHaveLength(2);
      expect((await registrations(id, 'pending')).counts).toEqual({ pending: 3, approved: 2, rejected: 0 });
      expect(api.mails()).toHaveLength(2);

      const late = await order(id, tickets[0].id);
      expect([late.status, late.body.error]).toEqual([400, 'ticket_sold_out']);

      await as('owner', 'POST', `/events/${id}/tickets/${tickets[0].id}`, { ...tickets[0], quantity: 3 });
      const refused = waiting[results.findIndex((r) => r.status === 409)];
      expect((await as('owner', 'POST', `/orders/${refused.orderId}/approve-registration`)).status).toBe(200);
    });
  });

  describe('rejecting', () => {
    it('sends one email, no SMS and no ticket, and is final', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      const url = `/orders/${r.orderId}/reject-registration`;
      await Promise.all([1, 2, 3].map(() => as('owner', 'POST', url)));

      const page = await as(null, 'GET', `/orders/${r.orderId}?token=${encodeURIComponent(r.token)}`);
      expect(page.body.order).toMatchObject({ status: 'failed', approvalStatus: 'rejected', attendees: [] });
      const mails = api.mails();
      expect(mails.map((m) => m.to)).toEqual([r.email]);
      expect(mails[0].html).toContain('could not approve your registration');
      expect(mails[0].html).not.toContain('/success');
      expect(api.sms).toEqual([]);
      expect(await sold(id, tickets[0].id)).toBe(0);

      const flip = await as('owner', 'POST', `/orders/${r.orderId}/approve-registration`);
      expect([flip.status, flip.body.error]).toEqual([409, 'registration_already_rejected']);
      expect((await as('owner', 'GET', `/events/${id}/attendees`)).body.attendees).toEqual([]);
    });

    it('cannot take back an approved ticket', async () => {
      const { id, tickets } = await mixedEvent();
      const r = await request(id, tickets[0].id);
      await as('owner', 'POST', `/orders/${r.orderId}/approve-registration`);
      const res = await as('owner', 'POST', `/orders/${r.orderId}/reject-registration`);
      expect([res.status, res.body.error]).toEqual([409, 'registration_already_approved']);
    });

    it('has one winner when approve and reject arrive together', async () => {
      const { id, tickets } = await mixedEvent();
      for (let i = 0; i < 4; i++) {
        const r = await request(id, tickets[0].id);
        const results = await Promise.all(
          ['approve', 'reject'].map((a) => as('owner', 'POST', `/orders/${r.orderId}/${a}-registration`))
        );
        expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
      }
      const { counts } = await registrations(id, 'approved');
      expect((await as('owner', 'GET', `/events/${id}/attendees`)).body.attendees).toHaveLength(counts.approved);
    });
  });

  describe('existing ticket flows', () => {
    it('still issues an ordinary free ticket straight away', async () => {
      const { id, tickets } = await mixedEvent();
      const who = person();
      const res = await order(id, tickets[2].id, who);
      expect(res.status).toBe(201);
      expect(res.body.approvalStatus).toBeUndefined();
      const page = await as(null, 'GET', `/orders/${res.body.orderId}?token=${encodeURIComponent(res.body.accessToken)}`);
      expect(page.body.order).toMatchObject({ status: 'paid', approvalStatus: null });
      expect(page.body.order.attendees[0].customFields).toBeUndefined();
      expect(api.mails().find((m) => m.to === who.email)?.subject).toBe('Ticket Booking Confirmation');
      expect(api.sms[0].message).toContain('have been confirmed');
      expect((await registrations(id, 'all')).registrations).toEqual([]);
    });

    it('asks a free ticket’s questions without approval when approval is off', async () => {
      const { id, tickets } = await createEvent([{ name: 'Free', price: 0, quantity: 5, checkoutQuestions: questions }]);
      const missing = await order(id, tickets[0].id, person(), {
        attendees: [{ ticketId: tickets[0].id, fullName: 'A', email: 'a@example.test' }],
      });
      expect(missing.body.error).toBe('missing_custom_field');
      expect((await order(id, tickets[0].id)).status).toBe(201);
      const list = await as('owner', 'GET', `/events/${id}/attendees`);
      expect(list.body.attendees[0].customFields).toEqual(answers);
    });

    it('charges and issues a paid order as before, keeping a free ticket’s answers', async () => {
      const { id, tickets } = await createEvent([
        { name: 'Premium', price: 3750, quantity: 10 },
        { name: 'Free', price: 0, quantity: 5, checkoutQuestions: questions },
      ]);
      const who = person();
      const started = await order(id, tickets[0].id, who, {
        tickets: tickets.map((t) => ({ ticketId: t.id, quantity: 1 })),
        attendees: tickets.map((t) => ({ ticketId: t.id, fullName: who.name, email: who.email, customFields: { ...answers, tq_extra: 'x' } })),
      }, '/payhere/initiate');
      expect(started.status, started.text).toBe(200);
      expect(started.body.fields.amount).toBe('3750.00');
      const { orderId, accessToken } = started.body;
      expect(started.body.hash).toBe(md5(`TEST${orderId}3750.00LKR${md5('secret')}`));

      // The organizer changes the questions while the buyer is paying.
      await as('owner', 'POST', `/events/${id}/tickets/${tickets[1].id}`, {
        ...tickets[1], checkoutQuestions: [{ label: 'Something new', type: 'text', required: true }],
      });
      const notify = await as(null, 'POST', '/payhere/notify', new URLSearchParams({
        merchant_id: 'TEST', order_id: orderId, payment_id: '9', payhere_amount: '3750.00', payhere_currency: 'LKR',
        status_code: '2', md5sig: md5(`TEST${orderId}3750.00LKR2${md5('secret')}`),
      }));
      expect([notify.status, notify.text]).toEqual([200, 'ok']);
      const page = await as(null, 'GET', `/orders/${orderId}?token=${encodeURIComponent(accessToken)}`);
      expect(page.body.order).toMatchObject({ status: 'paid', totalAmount: 3750, approvalStatus: null });
      expect(page.body.order.attendees.map((a: any) => a.customFields)).toEqual([undefined, answers]);
      expect(api.mails().map((m) => m.to).sort()).toEqual([who.email, 'owner@example.test'].sort());
    });
  });
});

describe.skipIf(!hasPhp || !!process.env.TEST_PG_DATABASE)('preview deployments, which share the production database', () => {
  it('never add the new columns, and keep ordinary tickets working', async () => {
    const api = await startApi({ VERCEL_ENV: 'preview' });
    try {
      // The SQLite test schema already has the columns, so remove them to match production before release.
      const event = { title: 'Preview', description: 'A long enough description.', date: '2030-01-01T10:00:00Z', location: 'Hall' };
      expect((await api.call('GET', '/health')).status).toBe(200);
      api.dropRegistrationColumns();
      const plain = await api.call('POST', '/events', { ...event, tickets: [{ name: 'Free', price: 0, quantity: 5 }] }, api.tokens.owner);
      expect(plain.status, plain.text).toBe(201);
      const list = await api.call('GET', `/events/${plain.body.eventId}/tickets`);
      expect(list.body.tickets[0]).toMatchObject({ requiresApproval: false, checkoutQuestions: [] });
      const approval = await api.call('POST', `/events/${plain.body.eventId}/tickets`, { name: 'A', price: 0, quantity: 5, requiresApproval: true }, api.tokens.owner);
      expect([approval.status, approval.body.error]).toEqual([503, 'registrations_unavailable']);
      const waiting = await api.call('GET', `/events/${plain.body.eventId}/registrations`, undefined, api.tokens.owner);
      expect(waiting.body.registrations).toEqual([]);
    } finally {
      api.stop();
    }
  }, 60_000);
});
