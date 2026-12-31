import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Account } from './helpers/api';
import { hasPhp } from './helpers/emails';

describe.skipIf(!hasPhp)('custom domain connect', () => {
  let api: Awaited<ReturnType<typeof startApi>>;

  const as = (who: Account | null, method: string, url: string, body?: unknown) =>
    api.call(method, url, body, who ? api.tokens[who] : undefined);

  const createEvent = async (title: string) => {
    const created = await as('owner', 'POST', '/events', {
      title,
      description: 'A long enough description.',
      date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      location: 'Town Hall',
      tickets: [{ name: 'General Admission', price: 5000, quantity: 100 }],
    });
    expect(created.status, created.text).toBe(201);
    return created.body.eventId as string;
  };

  beforeAll(async () => {
    api = await startApi();
  }, 60_000);
  afterAll(() => api?.stop());

  it('connects a domain when the path field is empty', async () => {
    const id = await createEvent('Bare Domain Night');
    const saved = await as('owner', 'POST', `/events/${id}/domain`, {
      domain: 'tickets.club-ctrl.com',
      path: null,
    });
    expect(saved.status, saved.text).toBe(200);
    expect(saved.body.customDomain).toBe('tickets.club-ctrl.com');
    expect(saved.body.customDomainPath ?? null).toBeNull();
    expect(saved.body.dns.records[0]).toMatchObject({
      type: 'CNAME',
      name: 'tickets',
      value: 'domains.bigturnout.co',
    });
  });

  it('splits a pasted host and path, and still accepts an explicit path', async () => {
    const pastedId = await createEvent('Pasted Path Night');
    const pasted = await as('owner', 'POST', `/events/${pastedId}/domain`, {
      domain: 'tickets.example-paste.com/cc',
      path: null,
    });
    expect(pasted.status, pasted.text).toBe(200);
    expect(pasted.body.customDomain).toBe('tickets.example-paste.com');
    expect(pasted.body.customDomainPath).toBe('cc');

    const explicitId = await createEvent('Explicit Path Night');
    const explicit = await as('owner', 'POST', `/events/${explicitId}/domain`, {
      domain: 'tickets.example-path.com',
      path: 'cc',
    });
    expect(explicit.status, explicit.text).toBe(200);
    expect(explicit.body.customDomain).toBe('tickets.example-path.com');
    expect(explicit.body.customDomainPath).toBe('cc');
  });
});
