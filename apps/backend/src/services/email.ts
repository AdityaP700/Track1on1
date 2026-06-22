import config from '../config.js';

/**
 * Transactional email via Resend's REST API (no SDK, matching the rest of the
 * codebase's fetch-based integrations). When RESEND_API_KEY is unconfigured,
 * every send is a graceful no-op that returns { sent: false } — the caller's
 * flow (DSAR verification, team invite) still succeeds, the email is simply
 * not delivered. This keeps local/dev and unconfigured deploys working.
 */

export function isEmailConfigured(): boolean {
  return Boolean(config.RESEND_API_KEY);
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<{ sent: boolean; id?: string; error?: string }> {
  if (!config.RESEND_API_KEY) {
    return { sent: false, error: 'email_unconfigured' };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.EMAIL_FROM,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn(`Resend send failed (${res.status}): ${body}`);
      return { sent: false, error: `resend_${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, id: json.id };
  } catch (error) {
    console.warn('Resend send threw (email not delivered):', error);
    return { sent: false, error: 'resend_exception' };
  }
}

/** Minimal HTML escape for interpolating untrusted values into email bodies. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BTN =
  'display:inline-block;padding:12px 22px;background:#6d28d9;color:#fff;' +
  'border-radius:8px;text-decoration:none;font-weight:600;font-family:sans-serif';
const WRAP = 'font-family:sans-serif;color:#1a1a1a;line-height:1.6;max-width:520px';

export async function sendPrivacyVerificationEmail(to: string, verifyUrl: string, workspaceName?: string) {
  const who = workspaceName ? esc(workspaceName) : 'a Track1on1 customer';
  return sendEmail({
    to,
    subject: 'Verify your data request',
    text: `You requested access to or deletion of your data held by ${workspaceName ?? 'a Track1on1 customer'}. Confirm here (expires in 24 hours): ${verifyUrl}`,
    html: `<div style="${WRAP}">
  <h2 style="margin:0 0 12px">Verify your data request</h2>
  <p>You (or someone using this email) requested access to or deletion of the data
  held about you by <strong>${who}</strong>.</p>
  <p>Confirm this request to continue. This link expires in 24 hours.</p>
  <p style="margin:24px 0"><a href="${esc(verifyUrl)}" style="${BTN}">Verify request</a></p>
  <p style="color:#666;font-size:13px">If you didn't make this request, you can safely ignore this email — no action will be taken.</p>
</div>`,
  });
}

export async function sendTeamInviteEmail(
  to: string,
  acceptUrl: string,
  workspaceName: string,
  role: string,
) {
  return sendEmail({
    to,
    subject: `You've been invited to ${workspaceName} on Track1on1`,
    text: `You've been invited to join ${workspaceName} on Track1on1 as ${role}. Accept here: ${acceptUrl}`,
    html: `<div style="${WRAP}">
  <h2 style="margin:0 0 12px">You're invited to ${esc(workspaceName)}</h2>
  <p>You've been invited to join <strong>${esc(workspaceName)}</strong> on Track1on1
  as <strong>${esc(role.toLowerCase())}</strong>.</p>
  <p style="margin:24px 0"><a href="${esc(acceptUrl)}" style="${BTN}">Accept invitation</a></p>
  <p style="color:#666;font-size:13px">This invitation expires in 7 days.</p>
</div>`,
  });
}
