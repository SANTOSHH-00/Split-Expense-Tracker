// Supabase Edge Function: send-group-invite
// Sends a direct group invitation email to non-registered users via Resend.
// Required Supabase secret: RESEND_API_KEY
// Optional Supabase secret: INVITE_FROM_EMAIL (defaults to SplitWise <onboarding@resend.dev>)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface InviteEmailPayload {
  email: string
  groupName: string
  inviterName: string
  inviteLink: string
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { email, groupName, inviterName, inviteLink } = (await req.json()) as InviteEmailPayload

    if (!email || !groupName || !inviteLink) {
      return new Response(
        JSON.stringify({ sent: false, reason: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    if (!resendApiKey) {
      return new Response(
        JSON.stringify({ sent: false, reason: 'RESEND_API_KEY is not configured' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const fromEmail = Deno.env.get('INVITE_FROM_EMAIL') || 'SplitWise <onboarding@resend.dev>'
    const safeInviter = escapeHtml(inviterName || 'Your friend')
    const safeGroup = escapeHtml(groupName)
    const safeLink = escapeHtml(inviteLink)

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; color: #18181b;">
        <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700;">You're invited to join "${safeGroup}" on SplitWise</h2>
        <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.5; color: #3f3f46;">
          <strong>${safeInviter}</strong> invited you to join the group <strong>${safeGroup}</strong> on SplitWise to track and split shared expenses together.
        </p>
        <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.5; color: #52525b;">
          Please register your SplitWise account using the button below. Once you complete registration, you will automatically become a member of <strong>${safeGroup}</strong>.
        </p>
        <a href="${safeLink}" style="display: inline-block; background: #10b981; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 22px; border-radius: 8px;">
          Register &amp; Join Group
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #71717a; word-break: break-all;">
          Or copy and paste this link into your browser:<br />
          ${safeLink}
        </p>
      </div>
    `

    const text = [
      `You're invited to join "${groupName}" on SplitWise`,
      '',
      `${inviterName || 'Your friend'} invited you to join "${groupName}" on SplitWise.`,
      '',
      'Register your SplitWise account using the link below, and you will automatically become a member of the group:',
      inviteLink,
    ].join('\n')

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: `You're invited to join "${groupName}" on SplitWise`,
        html,
        text,
      }),
    })

    if (!res.ok) {
      const errText = await res.text()
      return new Response(
        JSON.stringify({ sent: false, reason: errText }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const data = await res.json()
    return new Response(
      JSON.stringify({ sent: true, id: data.id }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    return new Response(
      JSON.stringify({ sent: false, reason: err instanceof Error ? err.message : 'Unknown error' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
