// =============================================================================
// Supabase Edge Function: contact
// -----------------------------------------------------------------------------
// Receives the website's contact form, saves it to `contact_messages`, then
// emails the club using Resend (https://resend.com). The email's Reply-To is
// the sender, so the secretary can just press "Reply" in Gmail.
//
// The recipient is read from the database (Admin -> Settings -> "Contact form
// sends to"), so the committee can change it without touching code.
//
// Secrets (Dashboard -> Edge Functions -> Secrets, or `supabase secrets set`):
//   RESEND_API_KEY    required to send email (without it messages are saved only)
//   CONTACT_FROM      optional, default "CCVC Website <onboarding@resend.dev>"
//   ALLOWED_ORIGINS   optional, comma-separated site URLs allowed to call this,
//                     e.g. "https://www.ccvc.com.au,https://lakasthellama.github.io"
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy:  supabase functions deploy contact --no-verify-jwt
// =============================================================================

import { createClient } from 'jsr:@supabase/supabase-js@2';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const FROM = Deno.env.get('CONTACT_FROM') ?? 'CCVC Website <onboarding@resend.dev>';
const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

// Best-effort per-IP limit (instances are short-lived; the database also
// limits each email address to 3 messages per 10 minutes).
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 5;
}

function cors(origin: string | null) {
  const allow = ALLOWED.length === 0 ? '*' : (origin && ALLOWED.includes(origin) ? origin : ALLOWED[0]);
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Please fill in the form and try again.' });
  }

  // Honeypot: a hidden "website" field only bots fill in. Pretend success.
  if (clean(body.website, 200)) return reply(200, { ok: true, emailed: false });

  const msg = {
    first_name: clean(body.first_name, 60),
    last_name: clean(body.last_name, 60),
    email: clean(body.email, 200).toLowerCase(),
    phone: clean(body.phone, 30),
    subject: clean(body.subject, 150),
    message: clean(body.message, 5000),
  };
  if (!msg.first_name) return reply(400, { error: 'Please enter your first name.' });
  if (!EMAIL_RE.test(msg.email)) return reply(400, { error: 'Please enter a valid email address.' });
  if (!msg.message) return reply(400, { error: 'Please enter a message.' });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  if (tooMany(ip)) return reply(429, { error: 'Too many messages - please try again later.' });

  // 1. Save it (so it's never lost, even if email fails).
  const { data: saved, error: saveErr } = await db.from('contact_messages').insert(msg).select('id').single();
  if (saveErr) {
    const friendly = saveErr.code === 'P0001' ? saveErr.message : 'Sorry, we could not save your message. Please email us instead.';
    return reply(saveErr.code === 'P0001' ? 429 : 500, { error: friendly });
  }

  // 2. Email the club.
  if (!RESEND_API_KEY) return reply(200, { ok: true, emailed: false });

  const { data: settings } = await db.from('settings').select('data').eq('id', 1).single();
  const contact = settings?.data?.contact ?? {};
  const to = contact.formRecipient || contact.email;
  if (!to) return reply(200, { ok: true, emailed: false });

  const fullName = `${msg.first_name} ${msg.last_name}`.trim();
  const subject = `Website message: ${msg.subject || 'General enquiry'} (from ${fullName})`;
  const lines: [string, string][] = [
    ['Name', fullName],
    ['Email', msg.email],
    ['Phone', msg.phone || '-'],
    ['Subject', msg.subject || '-'],
  ];
  const text = `${lines.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${msg.message}\n\n` +
    `-- Sent from the CCVC website contact form. Reply to this email to answer ${msg.first_name}.`;
  const html = `<table style="font-family:Arial,sans-serif;font-size:14px">${lines
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#555"><b>${k}</b></td><td>${escapeHtml(v)}</td></tr>`)
    .join('')}</table><p style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${escapeHtml(msg.message)}</p>` +
    `<p style="font-family:Arial,sans-serif;font-size:12px;color:#777">Sent from the CCVC website contact form. Reply to this email to answer ${escapeHtml(msg.first_name)}.</p>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: msg.email, subject, text, html }),
  });

  if (!res.ok) {
    console.error('Resend failed', res.status, await res.text());
    return reply(200, { ok: true, emailed: false }); // saved; committee will see it in Messages
  }
  await db.from('contact_messages').update({ email_sent: true }).eq('id', saved.id);
  return reply(200, { ok: true, emailed: true });
});
