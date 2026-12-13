import { supabase } from '../supabaseClient'

export interface InviteDispatchResult {
  email: string
  link: string
  isRegisteredUser: boolean
  userName?: string | null
  emailSent: boolean
}

export function getInviteExpiryISO(days = 7): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

export function buildInviteMailtoHref(params: {
  email: string
  groupName: string
  inviterName: string
  link: string
}): string {
  const { email, groupName, inviterName, link } = params
  const subject = encodeURIComponent(`You're invited to join "${groupName}" on SplitWise`)
  const body = encodeURIComponent(
    `Hi,\n\n${inviterName} invited you to join "${groupName}" on SplitWise so you can track and split shared expenses together.\n\nRegister your SplitWise account using the link below, and you will automatically become a group member:\n${link}`
  )
  return `mailto:${email}?subject=${subject}&body=${body}`
}

/**
 * Checks whether an email belongs to an existing SplitWise user:
 * - Registered user: creates a pending invite (delivered via in-app notification only, no email).
 * - Unregistered user: creates a pending invite and dispatches an email via the
 *   `send-group-invite` Edge Function so they can register and auto-join.
 */
export async function createAndDispatchGroupInvite(params: {
  groupId: string
  groupName: string
  invitedBy: string
  inviterName: string
  email: string
}): Promise<InviteDispatchResult> {
  const normalizedEmail = params.email.trim().toLowerCase()

  const { data: existingUser } = await supabase
    .from('users')
    .select('id, full_name')
    .ilike('email', normalizedEmail)
    .maybeSingle()

  const token = crypto.randomUUID()
  const expiresAt = getInviteExpiryISO()

  const { error: inviteErr } = await supabase.from('group_invites').insert({
    group_id: params.groupId,
    invited_by: params.invitedBy,
    email: normalizedEmail,
    token,
    status: 'pending',
    expires_at: expiresAt,
  })

  if (inviteErr) {
    throw new Error(inviteErr.message)
  }

  const link = `${window.location.origin}/invite/${token}`

  if (existingUser) {
    return {
      email: normalizedEmail,
      link,
      isRegisteredUser: true,
      userName: existingUser.full_name,
      emailSent: false,
    }
  }

  let emailSent = false
  try {
    const { data, error } = await supabase.functions.invoke('send-group-invite', {
      body: {
        email: normalizedEmail,
        groupName: params.groupName,
        inviterName: params.inviterName,
        inviteLink: link,
      },
    })
    if (!error && data?.sent) {
      emailSent = true
    }
  } catch {
    // Edge Function unavailable or not deployed; caller can show mailto/copy fallback
  }

  return {
    email: normalizedEmail,
    link,
    isRegisteredUser: false,
    emailSent,
  }
}
