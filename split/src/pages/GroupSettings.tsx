import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { getInitials, formatDate } from '../utils/formatters'
import { ArrowLeft, Plus, X, Trash2, UserMinus, UserPlus, Search, Shield, Mail, AlertTriangle, Copy, Bell, Check } from 'lucide-react'
import type { GroupMember, GroupInvite, GroupCategory } from '../types'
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
  const [memberSearch, setMemberSearch] = useState('')
  const [addingUserId, setAddingUserId] = useState<string | null>(null)
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null)
  const [memberError, setMemberError] = useState('')
  const [groupNameInput, setGroupNameInput] = useState('')
  const [groupCategoryInput, setGroupCategoryInput] = useState<GroupCategory>('other')
  const [savingGroup, setSavingGroup] = useState(false)
  const [groupInitId, setGroupInitId] = useState<string | null>(null)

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

  // Sync group name/category inputs when group loads
  if (data?.group && groupInitId !== data.group.id) {
    setGroupInitId(data.group.id)
    setGroupNameInput(data.group.name || '')
    setGroupCategoryInput((data.group.group_type as GroupCategory) || 'other')
  }

  // Admin: search registered users to add directly
  const { data: searchResults = [], isFetching: searchingUsers } = useQuery({
    queryKey: ['admin-user-search', memberSearch.trim()],
    queryFn: async () => {
      const q = memberSearch.trim()
      if (q.length < 2) return []
      const { data: usersData, error } = await supabase
        .from('users')
        .select('id, email, full_name')
        .or(`full_name.ilike.%${q}%,email.ilike.%${q}%`)
        .limit(8)
      if (error) return []
      return (usersData || []) as { id: string; email: string; full_name: string }[]
    },
    enabled: !!isCreator && memberSearch.trim().length >= 2,
  })

  const addMemberDirect = async (targetUser: { id: string; email: string; full_name: string }) => {
    if (!id || !isCreator || addingUserId) return
    setMemberError('')
    setAddingUserId(targetUser.id)
    try {
      const { error } = await supabase
        .from('group_members')
        .insert({ group_id: id, user_id: targetUser.id })
      if (error) throw error
      showToast(`${targetUser.full_name || targetUser.email} added to group`)
      setMemberSearch('')
      await refetch()
      qc.invalidateQueries({ queryKey: ['group', id] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Failed to add member')
    } finally {
      setAddingUserId(null)
    }
  }

  const saveGroupDetails = async () => {
    if (!id || !isCreator || savingGroup) return
    const trimmed = groupNameInput.trim()
    if (!trimmed) return
    setSavingGroup(true)
    try {
      const { error } = await supabase
        .from('groups')
        .update({ name: trimmed, group_type: groupCategoryInput })
        .eq('id', id)
      if (error) throw error
      showToast('Group details updated')
      refetch()
      qc.invalidateQueries({ queryKey: ['group', id] })
      qc.invalidateQueries({ queryKey: ['sidebar-groups'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Failed to update group')
    } finally {
      setSavingGroup(false)
    }
  }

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
    if (!isCreator || removingMemberId) return
    if (!confirm(`Remove ${memberName} from this group?`)) return
    setMemberError('')
    setRemovingMemberId(memberId)
    try {
      const { error } = await supabase.from('group_members').delete().eq('id', memberId)
      if (error) throw error
      showToast(`${memberName} removed`)
      await refetch()
      qc.invalidateQueries({ queryKey: ['group', id] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Failed to remove member')
    } finally {
      setRemovingMemberId(null)
    }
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
        {/* Admin: Group Details */}
        {isCreator && (
          <div className="card" style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Shield size={16} style={{ color: 'var(--color-primary)' }} />
                <h2 className="title-sm" style={{ margin: 0 }}>Group Details</h2>
              </div>
              <span className="badge" style={{ fontSize: 11 }}>Admin Access</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'end' }}>
              <div>
                <label className="form-label" htmlFor="group-name-edit">Group Name</label>
                <input
                  id="group-name-edit"
                  type="text"
                  className="input"
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  placeholder="Group name"
                />
              </div>
              <div>
                <label className="form-label" htmlFor="group-category-edit">Category</label>
                <select
                  id="group-category-edit"
                  className="input"
                  value={groupCategoryInput}
                  onChange={(e) => setGroupCategoryInput(e.target.value as GroupCategory)}
                >
                  <option value="trip">Trip</option>
                  <option value="home">Home</option>
                  <option value="couple">Couple</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={saveGroupDetails}
                disabled={savingGroup || !groupNameInput.trim()}
              >
                <Check size={14} />
                {savingGroup ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        )}

        {/* Members */}
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h2 className="title-sm" style={{ margin: 0 }}>Members ({members.length})</h2>
              <p className="caption" style={{ marginTop: 2 }}>
                {isCreator
                  ? 'As group admin, you can directly add registered users or remove members.'
                  : 'Only the group admin can add or remove members directly.'}
              </p>
            </div>
          </div>

          {memberError && (
            <div style={{
              background: 'var(--color-error-bg)', color: 'var(--color-error)',
              padding: '10px 12px', borderRadius: 'var(--radius-sm)',
              fontSize: 13, marginBottom: 14,
            }}>
              {memberError}
            </div>
          )}

          {/* Admin: Direct Add Member Search */}
          {isCreator && (
            <div style={{
              marginBottom: 18,
              padding: 14,
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-canvas-soft-2)',
              border: '1px solid var(--color-hairline)',
            }}>
              <label className="form-label" htmlFor="admin-add-member-search" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <UserPlus size={14} />
                Add existing user directly
              </label>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-muted)' }} />
                <input
                  id="admin-add-member-search"
                  type="text"
                  className="input"
                  placeholder="Search SplitWise users by name or email…"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  style={{ paddingLeft: 32 }}
                />
              </div>

              {memberSearch.trim().length >= 2 && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {searchingUsers ? (
                    <p className="caption">Searching users…</p>
                  ) : (() => {
                    const memberIds = new Set(members.map(m => m.user_id))
                    const available = searchResults.filter(u => !memberIds.has(u.id))
                    if (available.length === 0) {
                      return (
                        <p className="caption">
                          No matching non-member users found. Use "Invite a member" below to send an email invite.
                        </p>
                      )
                    }
                    return available.map(u => (
                      <div key={u.id} style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '8px 10px', borderRadius: 'var(--radius-sm)',
                        background: 'var(--color-canvas)', border: '1px solid var(--color-hairline)',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <div className="avatar avatar-sm">{getInitials(u.full_name || u.email)}</div>
                          <div style={{ minWidth: 0 }}>
                            <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--color-ink)', margin: 0 }} className="truncate">
                              {u.full_name}
                            </p>
                            <p className="caption truncate" style={{ margin: 0 }}>{u.email}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => addMemberDirect(u)}
                          disabled={addingUserId === u.id}
                        >
                          <Plus size={13} />
                          {addingUserId === u.id ? 'Adding…' : 'Add'}
                        </button>
                      </div>
                    ))
                  })()}
                </div>
              )}
            </div>
          )}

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
                      disabled={removingMemberId === m.id}
                      style={{ color: 'var(--color-error)' }}
                      aria-label={`Remove ${memberUser?.full_name}`}
                      title="Remove member"
                    >
                      <UserMinus size={14} />
                      Remove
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
