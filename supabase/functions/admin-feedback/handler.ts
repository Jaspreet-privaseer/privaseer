// Read-only list of extension feedback for the website admin.
const LIMIT = 200;
const COLUMNS = 'id, created_at, feedback_text, domain, url, extension_version, browser_version';

export interface Deps {
  readKey: string | undefined;
  db: any;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// Compare without leaking how many characters matched.
function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleFeedbackList(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (!deps.readKey || deps.readKey.length < 32) return json({ error: 'Not configured' }, 503);
  if (!sameKey(req.headers.get('x-feedback-key') ?? '', deps.readKey)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const { data, error } = await deps.db
    .from('user_feedback')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(LIMIT);

  if (error) return json({ error: 'Could not read feedback' }, 500);
  return json({ items: data ?? [] });
}
