import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { getInitials, formatDate } from '../utils/formatters'
import { ArrowLeft, Plus, X, Trash2, UserMinus, Mail, AlertTriangle, Copy, Bell } from 'lucide-react'
import type { GroupMember, GroupInvite } from '../types'
import { createAndDispatchGroupInvite, buildInviteMailtoHref } from '../utils/invites'

export function GroupSettings() {
  const { id } = useParams<{ id: string }>()
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [emailInput, setEmailInput] = useState('')
  const [emailError, setEmailError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [toast, setToast] = useState('')

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['group-settings', id],
    queryFn: async () => {
      const [groupRes, membersRes, invitesRes] = await Promise.all([
        supabase.from('groups').select('*').eq('id', id).single(),
        supabase.from('group_members').select('*, users(id, email, full_name)').eq('group_id', id),
        supabase.from('group_invites').select('*').eq('group_id', id).eq('status', 'pending'),
      ])
      const invites = (invitesRes.data || []) as GroupInvite[]
      const inviteEmails = invites.map((inv) => inv.email.toLowerCase())
      let registeredEmails = new Set<string>()
      if (inviteEmails.length > 0) {
        const { data: matchedUsers } = await supabase
          .from('users')
          .select('email')
          .in('email', inviteEmails)
        registeredEmails = new Set(
          (matchedUsers || []).map((u: { email: string }) => u.email.toLowerCase())
        )
      }
      return {
        group: groupRes.data,
        members: (membersRes.data || []) as GroupMember[],
        invites,
        registeredEmails,
      }
    },
    enabled: !!id,
  })

  const isCreator = data?.group?.created_by === user?.id

  const inviteMember = async () => {
    if (!id || !user || inviting) return
    const email = emailInput.trim().toLowerCase()
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('Enter a valid email')
      return
    }

    // Check if already a member
    const alreadyMember = data?.members.some((m) => m.users?.email?.toLowerCase() === email)
    if (alreadyMember) { setEmailError('Already a member'); return }

    // Check if already invited
    const alreadyInvited = data?.invites.some((inv) => inv.email.toLowerCase() === email)
    if (alreadyInvited) { setEmailError('An invitation is already pending for this email'); return }

    setInviting(true)
    try {
      const inviterName = profile?.full_name || user.email || 'Your friend'
      const result = await createAndDispatchGroupInvite({
        groupId: id,
        groupName: data?.group?.name || 'this group',
        invitedBy: user.id,
        inviterName,
        email,
      })

      if (result.isRegisteredUser) {
        showToast(`${result.userName || email} is on SplitWise — in-app notification sent!`)
      } else if (result.emailSent) {
        showToast(`Invitation email sent to ${email}!`)
      } else {
        showToast(`Invite created for ${email} — send the email or copy the link below`)
      }

      setEmailInput('')
      setEmailError('')
      refetch()
      qc.invalidateQueries({ queryKey: ['group', id] })
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Failed to send invite')
    } finally {
      setInviting(false)
    }
  }

  const removeMember = async (memberId: string, memberName: string) => {
    if (!isCreator) return
    if (!confirm(`Remove ${memberName} from this group?`)) return
    await supabase.from('group_members').delete().eq('id', memberId)
    showToast(`${memberName} removed`)
    refetch()
    qc.invalidateQueries({ queryKey: ['group', id] })
  }

  const revokeInvite = async (inviteId: string, email: string) => {
    await supabase.from('group_invites').update({ status: 'expired' }).eq('id', inviteId)
    showToast(`Invite revoked for ${email}`)
    refetch()
  }

  const deleteGroup = async () => {
    if (!confirm('Delete this group? All expenses and settlements will be permanently removed.')) return
    await supabase.from('groups').delete().eq('id', id)
    qc.invalidateQueries({ queryKey: ['sidebar-groups'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    navigate('/dashboard')
  }

  if (isLoading) return <div className="page-body"><div className="skeleton" style={{ height: 200 }} /></div>
  const group = data?.group
  const members = data?.members || []
  const invites = data?.invites || []

  return (
    <div className="detail-layout">
      <div className="page-header">
        <div className="page-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => navigate(`/groups/${id}`)} className="btn btn-ghost btn-sm" aria-label="Go back">
              <ArrowLeft size={16} />
            </button>
            <div>
              <p className="caption" style={{ marginBottom: 2 }}>{group?.name}</p>
              <h1 className="display-lg">Group settings</h1>
            </div>
          </div>
        </div>
      </div>

      <div className="page-body">
        {/* Members */}
        <div className="card" style={{ marginBottom: 20 }}>
          <h2 className="title-sm" style={{ marginBottom: 20 }}>Members ({members.length})</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {members.map((m) => {
              const memberUser = m.users
              const isCurrentUser = m.user_id === user?.id
              const isGroupCreator = m.user_id === group?.created_by

              return (
                <div key={m.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 0', borderBottom: '1px solid var(--color-hairline-soft)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div className="avatar avatar-md">{getInitials(memberUser?.full_name || '?')}</div>
                    <div>
                      <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-ink)' }}>
                        {memberUser?.full_name || 'Unknown'}
                        {isCurrentUser && <span className="badge" style={{ marginLeft: 6 }}>You</span>}
                        {isGroupCreator && <span className="badge" style={{ marginLeft: 6 }}>Admin</span>}
                      </p>
                      <p className="caption">{memberUser?.email}</p>
                    </div>
                  </div>
                  {isCreator && !isCurrentUser && (
                    <button
                      onClick={() => removeMember(m.id, memberUser?.full_name || 'Member')}
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--color-error)' }}
                      aria-label={`Remove ${memberUser?.full_name}`}
                    >
                      <UserMinus size={14} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Invite member */}
        <div className="card" style={{ marginBottom: 20 }}>
          <h2 className="title-sm" style={{ marginBottom: 4 }}>Invite a member</h2>
          <p className="body-sm text-muted" style={{ marginBottom: 16 }}>
            Existing SplitWise users get an in-app notification directly. New users receive an email invitation to register and join the group.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="email"
              className="input"
              placeholder="friend@example.com"
              value={emailInput}
              onChange={(e) => { setEmailInput(e.target.value); setEmailError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); inviteMember() } }}
              style={{ flex: 1 }}
            />
            <button onClick={inviteMember} disabled={inviting} className="btn btn-secondary" style={{ flexShrink: 0 }}>
              <Plus size={16} />
              {inviting ? 'Inviting…' : 'Invite'}
            </button>
          </div>
          {emailError && <p className="form-error" style={{ marginTop: 6 }}>{emailError}</p>}
        </div>

        {/* Pending invites */}
        {invites.length > 0 && (
          <div className="card" style={{ marginBottom: 20 }}>
            <h2 className="title-sm" style={{ marginBottom: 16 }}>Pending invites</h2>
            {invites.map((inv) => {
              const isRegistered = data?.registeredEmails?.has(inv.email.toLowerCase()) ?? false
              const inviterName = profile?.full_name || user?.email || 'Your friend'
              const inviteLink = `${window.location.origin}/invite/${inv.token}`
              return (
                <div key={inv.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 0', borderBottom: '1px solid var(--color-hairline-soft)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {isRegistered ? (
                      <Bell size={16} style={{ color: 'var(--color-primary)' }} />
                    ) : (
                      <Mail size={16} style={{ color: 'var(--color-muted)' }} />
                    )}
                    <div>
                      <p style={{ fontSize: 14, color: 'var(--color-ink)' }}>{inv.email}</p>
                      <p className="caption">
                        {isRegistered ? 'In-app notification' : 'Email invite'} · Expires {formatDate(inv.expires_at)}
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {!isRegistered && (
                      <>
                        <a
                          href={buildInviteMailtoHref({
                            email: inv.email,
                            groupName: group?.name || 'our group',
                            inviterName,
                            link: inviteLink,
                          })}
                          className="btn btn-primary btn-sm"
                          style={{ fontSize: 12, gap: 4, height: 28, textDecoration: 'none' }}
                          title="Send invitation via email"
                        >
                          <Mail size={13} />
                          Send Email
                        </a>
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(inviteLink)
                            showToast('Invite link copied!')
                          }}
                          className="btn btn-ghost btn-sm"
                          style={{ fontSize: 12, gap: 4, height: 28 }}
                          title="Copy invite link"
                        >
                          <Copy size={13} />
                          Copy Link
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => revokeInvite(inv.id, inv.email)}
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--color-error)' }}
                      aria-label="Revoke invite"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Danger zone */}
        {isCreator && (
          <div className="card" style={{ borderColor: 'var(--color-error)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <AlertTriangle size={18} style={{ color: 'var(--color-error)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 className="title-sm" style={{ color: 'var(--color-error)', marginBottom: 4 }}>Danger zone</h2>
                <p className="body-sm text-muted">Deleting this group is permanent and cannot be undone.</p>
              </div>
            </div>
            <button onClick={deleteGroup} className="btn btn-danger">
              <Trash2 size={14} />
              Delete group
            </button>
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
