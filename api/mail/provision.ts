import { createRoutingRule } from '../../src/lib/cloudflare-routing';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const { uid, username, displayName } = body as { uid?: string; username?: string; displayName?: string };

  if (!uid || !username) {
    return Response.json({ ok: false, error: 'uid and username required' }, { status: 400 });
  }

  const local = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (local.length < 3) {
    return Response.json({ ok: false, error: 'Invalid username' }, { status: 400 });
  }

  // Create Cloudflare routing rule: {username}@socializor.xyz -> Worker
  const cf = await createRoutingRule(local);
  if (!cf.ok) {
    return Response.json({ ok: false, error: `Cloudflare rule failed: ${cf.error}` }, { status: 502 });
  }

  // Mailbox is auto-created on first inbound, or can be pre-created via mail app API.
  // Both Firebase user and routing rule now exist for this email.
  return Response.json({
    ok: true,
    email: `${local}@socializor.xyz`,
    ruleId: cf.ruleId,
    note: 'Firebase user + Cloudflare routing rule created. Mailbox will be ready on first mail.',
  });
}
