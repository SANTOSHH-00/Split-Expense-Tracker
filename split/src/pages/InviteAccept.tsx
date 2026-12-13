import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { Wallet } from 'lucide-react'

export function InviteAccept() {
  const { token } = useParams<{ token: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [status, setStatus] = useState<'checking' | 'valid' | 'invalid' | 'joining' | 'done' | 'error'>(
    () => (token ? 'checking' : 'invalid')
  )
  const [groupName, setGroupName] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!token) return

    const joinGroup = async (groupId: string, inviteId: string) => {
      setStatus('joining')
      try {
        const { error: memberErr } = await supabase
          .from('group_members')
          .insert({ group_id: groupId, user_id: user?.id })

        if (memberErr && !memberErr.message.includes('duplicate')) throw memberErr

        await supabase
          .from('group_invites')
          .update({ status: 'accepted' })
          .eq('id', inviteId)

        qc.invalidateQueries({ queryKey: ['sidebar-groups'] })
        qc.invalidateQueries({ queryKey: ['dashboard'] })
        qc.invalidateQueries({ queryKey: ['pending-group-invites'] })
        qc.invalidateQueries({ queryKey: ['global-notifications-count'] })

        setStatus('done')
        setTimeout(() => navigate(`/groups/${groupId}`), 1500)
      } catch (e: unknown) {
        setErrorMsg(e instanceof Error ? e.message : 'Failed to join group')
        setStatus('error')
      }
    }

    const checkInvite = async () => {
      const { data, error } = await supabase
        .from('group_invites')
        .select('id, group_id, email, status, expires_at, groups(name)')
        .eq('token', token)
        .single()

      if (error || !data) {
        setStatus('invalid')
        return
      }
      const groupData = data.groups as unknown as { name: string } | null
      const resolvedGroupName = groupData?.name || 'this group'

      if (data.status !== 'pending') {
        if (data.status === 'accepted' && user) {
          const { data: existingMember } = await supabase
            .from('group_members')
            .select('id')
            .eq('group_id', data.group_id)
            .eq('user_id', user.id)
            .maybeSingle()

          if (existingMember) {
            setGroupName(resolvedGroupName)
            qc.invalidateQueries({ queryKey: ['sidebar-groups'] })
            qc.invalidateQueries({ queryKey: ['dashboard'] })
            qc.invalidateQueries({ queryKey: ['pending-group-invites'] })
            qc.invalidateQueries({ queryKey: ['global-notifications-count'] })
            setStatus('done')
            setTimeout(() => navigate(`/groups/${data.group_id}`), 1500)
            return
          }
        }

        setStatus('invalid')
        setErrorMsg(data.status === 'accepted' ? 'This invite has already been accepted.' : 'This invite has expired.')
        return
      }
      if (new Date(data.expires_at) < new Date()) {
        setStatus('invalid')
        setErrorMsg('This invite link has expired.')
        return
      }

      setGroupName(resolvedGroupName)
      setStatus('valid')

      if (!user) {
        navigate(`/signup?invite=${token}`, { replace: true })
        return
      }

      await joinGroup(data.group_id, data.id)
    }

    checkInvite()
  }, [token, user, navigate, qc])

  const statusContent = {
    checking: { icon: '⏳', title: 'Checking invite…', desc: '' },
    valid: { icon: '✅', title: 'Joining group…', desc: `You're being added to ${groupName}` },
    invalid: { icon: '❌', title: 'Invalid invite', desc: errorMsg || 'This invite link is invalid or has expired.' },
    joining: { icon: '⏳', title: 'Joining…', desc: `Adding you to ${groupName}` },
    done: { icon: '🎉', title: 'Joined!', desc: `Welcome to ${groupName}. Redirecting…` },
    error: { icon: '⚠️', title: 'Something went wrong', desc: errorMsg },
  }[status]

  return (
    <div style={{
      minHeight: '100vh', background: 'var(--color-canvas)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
    }}>
      <div style={{ width: '100%', maxWidth: 400, textAlign: 'center' }}>
        <div style={{
          width: 48, height: 48, borderRadius: 12, background: 'var(--color-primary)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px',
        }}>
          <Wallet size={22} color="var(--color-on-primary)" />
        </div>
        <div className="card" style={{ padding: 40 }}>
          <div style={{ fontSize: 40, marginBottom: 16 }}>{statusContent.icon}</div>
          <h2 className="title-md" style={{ marginBottom: 8 }}>{statusContent.title}</h2>
          {statusContent.desc && <p className="body-sm text-muted">{statusContent.desc}</p>}
          {status === 'invalid' || status === 'error' ? (
            <button className="btn btn-primary" style={{ marginTop: 24 }} onClick={() => navigate('/dashboard')}>
              Go to dashboard
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
