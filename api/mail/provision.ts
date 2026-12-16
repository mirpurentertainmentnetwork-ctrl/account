import { createRoutingRule } from '../../src/lib/cloudflare-routing';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { uid, username } = body as { uid?: string; username?: string };

  if (!uid || !username) {
    return Response.json({ ok: false, error: 'uid and username required' }, { status: 400 });
  }

  const local = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (local.length < 3) {
    return Response.json({ ok: false, error: 'Invalid username' }, { status: 400 });
  }

  const cf = await createRoutingRule(local);
  if (!cf.ok) {
    return Response.json({ ok: false, error: `Cloudflare: ${cf.error}` }, { status: 502 });
  }

  return Response.json({ ok: true, email: `${local}@socializor.xyz`, ruleId: cf.ruleId });
}
