import { describe, expect, it, vi } from 'vitest';
import { handleFeedbackList } from '../../../../supabase/functions/admin-feedback/handler';

const key = 'k'.repeat(40);

function fakeDb(result: { data?: unknown[]; error?: unknown }) {
  const limit = vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  const order = vi.fn(() => ({ limit }));
  const select = vi.fn(() => ({ order }));
  return { from: vi.fn(() => ({ select })), select };
}

const request = (sent?: string, method = 'GET') =>
  new Request('https://example.test/functions/v1/admin-feedback', {
    method,
    headers: sent ? { 'x-feedback-key': sent } : {},
  });

describe('admin-feedback', () => {
  it('returns the feedback to a caller with the key', async () => {
    const db = fakeDb({ data: [{ id: '1', feedback_text: 'test' }] });
    const res = await handleFeedbackList(request(key), { readKey: key, db });
    expect(res.status).toBe(200);
    expect((await res.json()).items).toHaveLength(1);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(db.select.mock.calls[0]).not.toContain('installation_id');
  });

  it.each([undefined, 'wrong', 'k'.repeat(39) + 'x'])('refuses the key %s', async (sent) => {
    const db = fakeDb({});
    const res = await handleFeedbackList(request(sent), { readKey: key, db });
    expect(res.status).toBe(401);
    expect(db.from).not.toHaveBeenCalled();
  });

  it('stays closed when no key or a short key is set', async () => {
    const db = fakeDb({});
    expect((await handleFeedbackList(request(''), { readKey: undefined, db })).status).toBe(503);
    expect((await handleFeedbackList(request('abc'), { readKey: 'abc', db })).status).toBe(503);
  });

  it('only allows reading', async () => {
    const res = await handleFeedbackList(request(key, 'POST'), { readKey: key, db: fakeDb({}) });
    expect(res.status).toBe(405);
  });

  it('does not pass database errors on', async () => {
    const res = await handleFeedbackList(request(key), { readKey: key, db: fakeDb({ error: { message: 'secret detail' } }) });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret detail');
  });
});
