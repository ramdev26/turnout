import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CheckoutFieldDefinition } from '../src/types';
import { FILE_UPLOADING } from '../src/utils/checkoutFiles';
import { normalizeCheckoutFields, validateCustomFieldValues } from '../src/utils/checkoutFields';
import { startApi, type Account } from './helpers/api';
import { hasPhp } from './helpers/emails';

const MB = 1024 * 1024;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.from('ffd8ffc00011080001000103011100021101031101ffd9', 'hex');
const WEBP = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const padded = (head: Buffer, size: number) => Buffer.concat([head, Buffer.alloc(size - head.length)]);
const md5 = (value: string) => createHash('md5').update(value).digest('hex').toUpperCase();

const studentId = { id: 'sid', key: 'student_id', label: 'Student ID', type: 'file', required: true };
const cv = { label: 'Your CV', type: 'file', required: false };
const FILE_REF = /file_[a-f0-9]{32}/;

describe('file fields in the browser', () => {
  const field = studentId as CheckoutFieldDefinition;

  it('keeps the type and needs a file only when it is required', () => {
    expect(normalizeCheckoutFields([{ ...field, placeholder: 'x' }])).toEqual([field]);
    expect(validateCustomFieldValues([field], {})).toBe('Student ID is required.');
    expect(validateCustomFieldValues([{ ...field, required: false }], {})).toBeNull();
    expect(validateCustomFieldValues([field], { student_id: `file_${'a'.repeat(32)}` })).toBeNull();
  });

  it('waits for an upload that is still running, even when the file is optional', () => {
    const error = validateCustomFieldValues([{ ...field, required: false }], { student_id: FILE_UPLOADING });
    expect(error).toBe('Wait for the “Student ID” file to finish uploading.');
  });
});

/** Shortcuts for one running API. */
function helpers(getApi: () => Awaited<ReturnType<typeof startApi>>) {
  const as = (who: Account | null, method: string, url: string, body?: unknown) =>
    getApi().call(method, url, body, who ? getApi().tokens[who] : undefined);

  const createEvent = async (tickets: any[], checkoutFields: any[] = [], customization: Record<string, unknown> = {}) => {
    const created = await as('owner', 'POST', '/events', {
      title: 'Evening Talk',
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      templateId: 'template-14',
      tickets,
      customization: { checkoutFields, ...customization },
    });
    expect(created.status, created.text).toBe(201);
    const id = created.body.eventId as string;
    return { id, tickets: (await as(null, 'GET', `/events/${id}/tickets`)).body.tickets as any[] };
  };

  const upload = (
    eventId: string,
    { bytes = PNG, name = 'student id.png', type = 'image/png', fieldKey = 'student_id', who = null as Account | null } = {}
  ) => {
    const form = new FormData();
    form.append('fieldKey', fieldKey);
    form.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
    return as(who, 'POST', `/events/${eventId}/checkout-files`, form);
  };
  const uploaded = async (eventId: string, options: Parameters<typeof upload>[1] = {}) => {
    const res = await upload(eventId, options);
    expect(res.status, res.text).toBe(201);
    return res.body.file.ref as string;
  };

  let people = 0;
  const order = (eventId: string, holders: { ticketId: string; customFields?: unknown }[], url = '/orders') => {
    const email = `guest.${++people}@example.test`;
    const counts = new Map<string, number>();
    for (const h of holders) counts.set(h.ticketId, (counts.get(h.ticketId) ?? 0) + 1);
    return as(null, 'POST', url, {
      eventId,
      buyerName: 'Guest',
      buyerEmail: email,
      buyerPhone: '0771234567',
      acceptedOrganizerTerms: true,
      acceptedEventPolicy: true,
      tickets: [...counts].map(([ticketId, quantity]) => ({ ticketId, quantity })),
      attendees: holders.map((h, i) => ({ fullName: `Guest ${i + 1}`, email, phone: '0771234567', ...h })),
    });
  };
  const attendees = async (eventId: string) =>
    ((await as('owner', 'GET', `/events/${eventId}/attendees`)).body.attendees as any[]).sort((a, b) => Number(a.id) - Number(b.id));
  const open = (who: Account | null, eventId: string, fileId: string) => as(who, 'GET', `/events/${eventId}/checkout-files/${fileId}`);
  return { as, createEvent, upload, uploaded, order, attendees, open };
}

describe.skipIf(!hasPhp)('files attached to checkout questions', () => {
  let api: Awaited<ReturnType<typeof startApi>>;
  const { as, createEvent, upload, uploaded, order, attendees, open } = helpers(() => api);
  const free = { name: 'Free', price: 0, quantity: 20 };
  const stored = () => {
    const dir = path.join(api.uploads, 'checkout-files');
    return fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => fs.readFileSync(path.join(dir, name))) : [];
  };

  beforeAll(async () => {
    api = await startApi();
  }, 60_000);
  afterAll(() => api?.stop());
  beforeEach(() => api.clearMessages());

  describe('uploading', () => {
    it.each([
      ['JPG', JPG, 'jpg', 'image/jpeg'],
      ['PNG', PNG, 'png', 'image/png'],
      ['WebP', WEBP, 'webp', 'image/webp'],
      ['PDF', PDF, 'pdf', 'application/pdf'],
    ])('accepts %s and gives the same file back to the organizer', async (_name, bytes, ext, mimeType) => {
      const { id, tickets } = await createEvent([free], [studentId]);
      // The claimed name and type are wrong on purpose: only the contents count.
      const ref = await uploaded(id, { bytes, name: 'my card.html', type: 'text/html' });
      const placed = await order(id, [{ ticketId: tickets[0].id, customFields: { student_id: ref } }]);
      expect(placed.status, placed.text).toBe(201);

      const [guest] = await attendees(id);
      expect(guest.customFields).toEqual({ student_id: `my card.${ext}` });
      expect(guest.customFiles).toEqual({
        student_id: { id: expect.any(String), name: `my card.${ext}`, size: bytes.length, mimeType },
      });
      const file = await open('owner', id, guest.customFiles.student_id.id);
      expect(file.status).toBe(200);
      expect(file.bytes.equals(bytes)).toBe(true);
      expect(file.headers.get('content-type')).toBe(mimeType);
      expect(file.headers.get('x-content-type-options')).toBe('nosniff');
      expect(file.headers.get('cache-control')).toBe('private, no-store');
      expect(file.headers.get('content-disposition')).toContain(`inline; filename="my card.${ext}"`);
    });

    it('refuses other types, however they are disguised', async () => {
      const { id } = await createEvent([free], [studentId]);
      const html = Buffer.from('<html><script>alert(1)</script></html>');
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      const gif = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');
      for (const bytes of [html, svg, gif, Buffer.from('MZ\x90\x00'), Buffer.concat([html, PDF]), PNG.subarray(0, 6)]) {
        const res = await upload(id, { bytes, name: 'student-id.png', type: 'image/png' });
        expect([res.status, res.body.error]).toEqual([415, 'file_type_not_allowed']);
      }
    });

    it('accepts exactly 4 MB and nothing larger', async () => {
      const { id } = await createEvent([free], [studentId]);
      expect((await upload(id, { bytes: padded(PNG, 4 * MB) })).status).toBe(201);
      for (const size of [4 * MB + 1, 5.9 * MB, 7 * MB]) {
        const res = await upload(id, { bytes: padded(PNG, Math.floor(size)) });
        expect([size, res.status, res.body.error]).toEqual([size, 413, 'file_too_large']);
        expect(res.body.message).toContain('4 MB');
      }
      expect((await upload(id, { bytes: Buffer.alloc(0) })).body.error).toBe('file_missing');
    });

    it('only takes files for a file question of that event, while tickets are on sale', async () => {
      const { id } = await createEvent([{ ...free, checkoutQuestions: [cv] }], [studentId, { key: 'school', label: 'School', type: 'text' }]);
      expect((await upload(id, { fieldKey: 'tq_your_cv' })).status).toBe(201);
      for (const fieldKey of ['school', 'nothing', '']) {
        expect([fieldKey, (await upload(id, { fieldKey })).body.error]).toEqual([fieldKey, 'not_a_file_field']);
      }
      expect((await upload('999999')).status).toBe(404);

      const locked = await createEvent([free], [studentId], { privateAccess: true });
      expect((await upload(locked.id)).status).toBe(403);
      expect((await upload(locked.id, { who: 'stranger' })).status).toBe(403);
      expect((await upload(locked.id, { who: 'editor' })).status).toBe(201);
    });

    it('cleans up names that could break a page, a header or a spreadsheet', async () => {
      const { id } = await createEvent([free], [studentId]);
      const name = async (raw: string) => (await upload(id, { name: raw })).body.file.name;
      expect(await name('=HYPERLINK(1).png')).toBe('HYPERLINK(1).png');
      expect(await name('..\\..\\etc\\pass<b>wd.php')).toBe('pass b wd.png');
      expect(await name('හැඳුනුම්පත.jpeg')).toBe('හැඳුනුම්පත.png');
      expect(await name('.png')).toBe('file.png');
      expect((await name(`${'x'.repeat(300)}.png`)).length).toBe(104);
    });

    it('stops someone who uploads again and again without ordering', async () => {
      const { id } = await createEvent([free], [studentId]);
      const from = (ip: string) => {
        const form = new FormData();
        form.append('fieldKey', 'student_id');
        form.append('file', new Blob([new Uint8Array(PNG)]), 'a.png');
        return fetch(`${api.origin}/api/events/${id}/checkout-files`, { method: 'POST', body: form, headers: { 'X-Forwarded-For': ip } });
      };
      const first = await (await from('203.0.113.9')).json();
      // Taking a file back does not earn another try.
      await as(null, 'POST', `/events/${id}/checkout-files/remove`, { ref: first.file.ref });
      for (let i = 1; i < 60; i++) expect((await from('203.0.113.9')).status).toBe(201);
      expect((await from('203.0.113.9')).status).toBe(429);
      expect((await from('203.0.113.10')).status).toBe(201);
    });
  });

  describe('ordering', () => {
    it('needs a required file and allows an optional one to be left out, for both kinds of question', async () => {
      const { id, tickets } = await createEvent(
        [{ ...free, checkoutQuestions: [{ ...cv, required: true }] }, { ...free, name: 'Plain' }],
        [{ ...studentId, required: false }]
      );
      const missing = await order(id, [{ ticketId: tickets[0].id, customFields: {} }]);
      expect([missing.status, missing.body.error, missing.body.field]).toEqual([400, 'missing_custom_field', 'tq_your_cv']);
      expect((await order(id, [{ ticketId: tickets[1].id, customFields: {} }])).status).toBe(201);

      const strict = await createEvent([free], [studentId]);
      const none = await order(strict.id, [{ ticketId: strict.tickets[0].id }]);
      expect(none.status).toBe(400);
    });

    it('refuses anything that is not a file uploaded for this event and question', async () => {
      const { id, tickets } = await createEvent(
        [{ ...free, checkoutQuestions: [cv] }], [studentId, { ...studentId, key: 'photo', label: 'Photo', required: false }]
      );
      const other = await createEvent([free], [studentId]);
      const mine = await uploaded(id);
      const removed = await uploaded(id);
      await as(null, 'POST', `/events/${id}/checkout-files/remove`, { ref: removed });

      const attempts: [string, Record<string, string>][] = [
        ['student_id', { student_id: 'https://example.test/evil.pdf' }],
        ['student_id', { student_id: FILE_UPLOADING }],
        ['student_id', { student_id: `file_${'0'.repeat(32)}` }],
        ['student_id', { student_id: await uploaded(other.id) }],
        ['student_id', { student_id: await uploaded(id, { fieldKey: 'photo' }) }],
        ['student_id', { student_id: removed }],
        ['tq_your_cv', { student_id: mine, tq_your_cv: mine }],
        ['tq_your_cv', { student_id: mine, tq_your_cv: 'cv.pdf' }],
      ];
      for (const [field, customFields] of attempts) {
        const res = await order(id, [{ ticketId: tickets[0].id, customFields }]);
        expect([res.status, res.body.error, res.body.field], JSON.stringify(customFields)).toEqual([400, 'invalid_custom_field', field]);
      }
      expect(await attendees(id)).toEqual([]);
      expect((await order(id, [{ ticketId: tickets[0].id, customFields: { student_id: mine } }])).status).toBe(201);
    });

    it('keeps each ticket holder’s own file', async () => {
      const { id, tickets } = await createEvent([{ ...free, checkoutQuestions: [cv] }], [studentId]);
      const holders = [];
      for (const [i, bytes] of [PNG, JPG].entries()) {
        holders.push({
          ticketId: tickets[0].id,
          customFields: {
            student_id: await uploaded(id, { bytes, name: `id-${i}` }),
            tq_your_cv: await uploaded(id, { bytes: PDF, name: `cv-${i}.pdf`, fieldKey: 'tq_your_cv' }),
          },
        });
      }
      expect((await order(id, holders)).status).toBe(201);
      const guests = await attendees(id);
      expect(guests.map((g) => g.customFields)).toEqual([
        { student_id: 'id-0.png', tq_your_cv: 'cv-0.pdf' },
        { student_id: 'id-1.jpg', tq_your_cv: 'cv-1.pdf' },
      ]);
      expect((await open('owner', id, guests[1].customFiles.student_id.id)).bytes.equals(JPG)).toBe(true);
    });

    it('works for a card payment, a second try at paying, and a question that changed in between', async () => {
      const { id, tickets } = await createEvent([{ name: 'Premium', price: 3750, quantity: 10 }], [studentId]);
      const ref = await uploaded(id);
      const holder = [{ ticketId: tickets[0].id, customFields: { student_id: ref } }];
      const bad = await order(id, [{ ...holder[0], customFields: { student_id: 'x' } }], '/payhere/initiate');
      expect(bad.body.error).toBe('invalid_custom_field');
      expect((await order(id, holder, '/payhere/initiate')).status).toBe(200);
      // The buyer closed the payment page: the file they already sent is safe from removal and works again.
      await as(null, 'POST', `/events/${id}/checkout-files/remove`, { ref });
      const { orderId } = (await order(id, holder, '/payhere/initiate')).body;

      const notify = await as(null, 'POST', '/payhere/notify', new URLSearchParams({
        merchant_id: 'TEST', order_id: orderId, payment_id: '9', payhere_amount: '3750.00', payhere_currency: 'LKR',
        status_code: '2', md5sig: md5(`TEST${orderId}3750.00LKR2${md5('secret')}`),
      }));
      expect([notify.status, notify.text]).toEqual([200, 'ok']);
      const [guest] = await attendees(id);
      expect((await open('owner', id, guest.customFiles.student_id.id)).bytes.equals(PNG)).toBe(true);
    });

    it('issues a paid ticket even when a text question became a file question while the buyer was paying', async () => {
      const school = { id: 's', key: 'student_id', label: 'Student number', type: 'text', required: true };
      const { id, tickets } = await createEvent([{ name: 'Premium', price: 3750, quantity: 10 }], [school]);
      const { orderId } = (await order(id, [{ ticketId: tickets[0].id, customFields: { student_id: 'S-42' } }], '/payhere/initiate')).body;
      const saved = await as('owner', 'POST', `/events/${id}/branding`, { checkoutFields: [studentId] });
      expect(saved.status, saved.text).toBe(200);
      expect((await as(null, 'GET', `/events/${id}`)).body.event.customization.checkoutFields[0].type).toBe('file');
      await as(null, 'POST', '/payhere/notify', new URLSearchParams({
        merchant_id: 'TEST', order_id: orderId, payment_id: '10', payhere_amount: '3750.00', payhere_currency: 'LKR',
        status_code: '2', md5sig: md5(`TEST${orderId}3750.00LKR2${md5('secret')}`),
      }));
      const [guest] = await attendees(id);
      expect(guest.customFields).toEqual({ student_id: 'S-42' });
      expect(guest.customFiles).toBeUndefined();
    });

    it('works for a bank transfer', async () => {
      const profile = await as('owner', 'POST', '/me/organizer-profile', {
        organizationName: 'Org', bankAccountHolderName: 'Org', bankName: 'Bank', bankBranch: 'Main', bankAccountNumber: '123456',
      });
      expect(profile.status, profile.text).toBe(200);
      const { id, tickets } = await createEvent([{ name: 'Premium', price: 500, quantity: 10 }], [studentId], { allowBankTransfer: true });
      const placed = await order(id, [{ ticketId: tickets[0].id, customFields: { student_id: await uploaded(id) } }], '/orders/bank-transfer');
      expect(placed.status, placed.text).toBe(201);
      const slip = new FormData();
      slip.append('file', new Blob([new Uint8Array(PNG)], { type: 'image/png' }), 'slip.png');
      const { orderId, accessToken } = placed.body;
      expect((await as(null, 'POST', `/orders/${orderId}/bank-transfer-slip?token=${encodeURIComponent(accessToken)}`, slip)).status).toBe(200);
      expect((await as('owner', 'POST', `/orders/${orderId}/confirm-bank-transfer`)).status).toBe(200);
      const [guest] = await attendees(id);
      expect(guest.customFiles.student_id.name).toBe('student id.png');
    });

    it('works when the organizer adds someone by hand', async () => {
      const { id, tickets } = await createEvent([free], [studentId]);
      const add = (customFields: unknown) =>
        as('editor', 'POST', `/events/${id}/attendees`, {
          ticketId: tickets[0].id, fullName: 'Walk In', email: 'walk@example.test', customFields, sendEmail: false,
        });
      expect((await add({})).body.error).toBe('missing_custom_field');
      expect((await add({ student_id: 'https://example.test/x' })).body.error).toBe('invalid_custom_field');
      const added = await add({ student_id: await uploaded(id, { who: 'editor' }) });
      expect(added.status, added.text).toBe(201);
      expect(added.body.attendee.customFiles.student_id.name).toBe('student id.png');
    });

    it('still takes every older kind of answer', async () => {
      const fields = [
        { key: 'nic', label: 'NIC', required: true },
        { key: 'meal', label: 'Meal', type: 'select', required: true, options: [{ id: 'v', label: 'Veg', value: 'veg' }] },
        { key: 'age', label: 'Age', type: 'number' },
      ];
      const { id, tickets } = await createEvent([free], fields);
      const answers = { nic: 'file_not_a_file', meal: 'veg', age: '20' };
      expect((await order(id, [{ ticketId: tickets[0].id, customFields: answers }])).status).toBe(201);
      const [guest] = await attendees(id);
      expect(guest.customFields).toEqual(answers);
      expect(guest.customFiles).toBeUndefined();
    });
  });

  describe('approvals and access', () => {
    const request = async () => {
      const { id, tickets } = await createEvent([{ ...free, requiresApproval: true, checkoutQuestions: [cv] }], [studentId]);
      const refs = { student_id: await uploaded(id), tq_your_cv: await uploaded(id, { bytes: PDF, name: 'cv.pdf', fieldKey: 'tq_your_cv' }) };
      const placed = await order(id, [{ ticketId: tickets[0].id, customFields: refs }]);
      expect(placed.body.approvalStatus, placed.text).toBe('pending');
      return { id, refs, orderId: placed.body.orderId as string, token: placed.body.accessToken as string };
    };

    it('shows both files on the request, before and after approving', async () => {
      const { id, orderId } = await request();
      const list = await as('viewer', 'GET', `/events/${id}/registrations?status=pending`);
      const answers = list.body.registrations[0].attendees[0].answers;
      expect(answers.map((a: any) => [a.label, a.answer, a.file.name])).toEqual([
        ['Student ID', 'student id.png', 'student id.png'],
        ['Your CV', 'cv.pdf', 'cv.pdf'],
      ]);
      expect((await open('viewer', id, answers[1].file.id)).bytes.equals(PDF)).toBe(true);

      const approved = await as('owner', 'POST', `/orders/${orderId}/approve-registration`);
      expect(approved.body.registration.attendees[0].answers[0].file.name).toBe('student id.png');
      const [guest] = await attendees(id);
      expect(guest.customFiles.tq_your_cv.id).toBe(answers[1].file.id);
    });

    it('opens a file only for people who can see that attendee’s answers', async () => {
      const { id } = await request();
      const other = await createEvent([free], [studentId]);
      const answers = (await as('owner', 'GET', `/events/${id}/registrations`)).body.registrations[0].attendees[0].answers;
      const fileId = answers[0].file.id;
      expect((await open(null, id, fileId)).status).toBe(401);
      expect((await open('buyer', id, fileId)).status).toBe(403);
      expect((await open('stranger', id, fileId)).status).toBe(403);
      for (const who of ['owner', 'editor', 'viewer'] as const) expect([who, (await open(who, id, fileId)).status]).toEqual([who, 200]);
      expect((await open('owner', other.id, fileId)).status).toBe(404);

      // A file that was never submitted is not anyone's answer.
      await uploaded(id);
      expect((await open('owner', id, String(Number(fileId) + 2))).status).toBe(404);
    });

    it('never shows a buyer, a message or an organizer list the file’s ref', async () => {
      const { id, refs, orderId, token } = await request();
      await as('owner', 'POST', `/orders/${orderId}/approve-registration`);
      const page = await as(null, 'GET', `/orders/${orderId}?token=${encodeURIComponent(token)}`);
      expect(page.body.order.attendees).toHaveLength(1);
      for (const res of [
        page,
        await as(null, 'GET', `/events/${id}`),
        await as('owner', 'GET', `/orders/${orderId}`),
        await as('owner', 'GET', '/organizer/orders'),
      ]) {
        expect(res.status).toBe(200);
        expect(res.text).not.toMatch(FILE_REF);
        expect(res.text).not.toContain('cv.pdf');
      }
      const lists = [`/events/${id}/registrations?status=all`, `/events/${id}/attendees`, `/events/${id}/attendees.csv`];
      for (const url of lists) {
        const res = await as('owner', 'GET', url);
        expect(res.text).toContain('cv.pdf');
        expect(res.text).not.toMatch(FILE_REF);
        expect(res.text).not.toMatch(/local:|blob\.vercel|encryption/);
      }
      expect(api.mails().length).toBeGreaterThan(0);
      const messages = JSON.stringify([api.mails(), api.sms]);
      expect(messages).not.toMatch(FILE_REF);
      expect(messages).not.toContain('cv.pdf');
      expect(api.log()).not.toContain(refs.student_id);
    });
  });

  it('stores files encrypted, and deletes one that the buyer takes back', async () => {
    const { id } = await createEvent([free], [studentId]);
    const secret = Buffer.concat([PDF, Buffer.from('NIC 200012345678')]);
    const before = stored().length;
    const ref = await uploaded(id, { bytes: secret });
    const files = stored();
    expect(files).toHaveLength(before + 1);
    expect(files.some((bytes) => bytes.includes('NIC 2000') || bytes.includes('%PDF-'))).toBe(false);

    const other = await createEvent([free], [studentId]);
    await as(null, 'POST', `/events/${other.id}/checkout-files/remove`, { ref });
    expect(stored()).toHaveLength(before + 1);
    await as(null, 'POST', `/events/${id}/checkout-files/remove`, { ref });
    expect(stored()).toHaveLength(before);
  });
});

describe.skipIf(!hasPhp || !!process.env.TEST_PG_DATABASE)('file storage on Vercel', () => {
  it('sends only encrypted bytes to Blob, and reads and deletes them there', async () => {
    const blobs = new Map<string, Buffer>();
    const calls: string[] = [];
    let down = false;
    const store = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const url = new URL(req.url!, base());
        calls.push(`${req.method} ${url.pathname}`);
        if (down) return res.writeHead(500).end();
        if (req.method === 'PUT') {
          const pathname = `/files/${url.searchParams.get('pathname')}`;
          blobs.set(pathname, body);
          return res.end(JSON.stringify({ url: base() + pathname }));
        }
        if (req.method === 'POST') {
          for (const target of JSON.parse(body.toString()).urls) blobs.delete(new URL(target).pathname);
          return res.end('null');
        }
        const found = blobs.get(url.pathname);
        return found ? res.end(found) : res.writeHead(404).end();
      });
    });
    const base = () => `http://127.0.0.1:${(store.address() as AddressInfo).port}`;
    await new Promise<void>((done) => store.listen(0, '127.0.0.1', done));
    const api = await startApi({
      VERCEL: '1', VERCEL_ENV: 'production', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test_token', VERCEL_BLOB_API_URL: base(),
    });
    try {
      const { as, createEvent, upload, uploaded, order, attendees, open } = helpers(() => api);
      const { id, tickets } = await createEvent([{ name: 'Free', price: 0, quantity: 5 }], [studentId]);
      const ref = await uploaded(id, { bytes: PDF, name: 'nimal perera.pdf' });
      const [[pathname, sealed]] = [...blobs];
      expect(pathname).toMatch(/^\/files\/checkout-files\/[a-f0-9]{32}\.bin$/);
      expect(sealed.includes('%PDF-')).toBe(false);

      await order(id, [{ ticketId: tickets[0].id, customFields: { student_id: ref } }]);
      const [guest] = await attendees(id);
      const fileId = guest.customFiles.student_id.id;
      expect((await open('owner', id, fileId)).bytes.equals(PDF)).toBe(true);

      const extra = await uploaded(id);
      await as(null, 'POST', `/events/${id}/checkout-files/remove`, { ref: extra });
      expect(calls.at(-1)).toBe('POST /delete');
      expect(blobs.size).toBe(1);

      sealed[sealed.length - 1] ^= 1;
      expect((await open('owner', id, fileId)).body.error).toBe('file_unavailable');
      down = true;
      const refused = await upload(id);
      expect([refused.status, refused.body.error]).toEqual([503, 'uploads_unavailable']);
      expect(fs.existsSync(path.join(api.uploads, 'checkout-files'))).toBe(false);
    } finally {
      api.stop();
      store.close();
    }
  }, 60_000);

  it('takes ordinary orders before any file was ever uploaded', async () => {
    const api = await startApi();
    try {
      const { createEvent, order, attendees } = helpers(() => api);
      const { id, tickets } = await createEvent([{ name: 'Free', price: 0, quantity: 5 }]);
      const placed = await order(id, [{ ticketId: tickets[0].id }]);
      expect(placed.status, placed.text).toBe(201);
      expect(await attendees(id)).toHaveLength(1);
    } finally {
      api.stop();
    }
  }, 60_000);

  it('never creates the table from a preview deployment, and keeps other orders working', async () => {
    const api = await startApi({ VERCEL_ENV: 'preview' });
    try {
      const { createEvent, upload, order, attendees } = helpers(() => api);
      const { id, tickets } = await createEvent([{ name: 'Free', price: 0, quantity: 5 }], [{ ...studentId, required: false }]);
      const res = await upload(id);
      expect([res.status, res.body.error]).toEqual([503, 'uploads_unavailable']);
      const placed = await order(id, [{ ticketId: tickets[0].id, customFields: {} }]);
      expect(placed.status, placed.text).toBe(201);
      expect(await attendees(id)).toHaveLength(1);
    } finally {
      api.stop();
    }
  }, 60_000);
});
