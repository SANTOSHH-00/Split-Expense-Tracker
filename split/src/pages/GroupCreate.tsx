import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { X, Plus, ArrowLeft, Mail, Copy, Check, ArrowRight, CheckCircle2, Bell } from 'lucide-react'
import { createAndDispatchGroupInvite, buildInviteMailtoHref, type InviteDispatchResult } from '../utils/invites'

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(80),
})

type FormValues = z.infer<typeof schema>

export function GroupCreate() {
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [emails, setEmails] = useState<string[]>([])
  const [emailInput, setEmailInput] = useState('')
  const [emailError, setEmailError] = useState('')
  const [serverError, setServerError] = useState('')
  const [createdGroup, setCreatedGroup] = useState<{ id: string; name: string; invites: InviteDispatchResult[] } | null>(null)
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null)

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  const addEmail = () => {
    const e = emailInput.trim().toLowerCase()
    if (!e) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      setEmailError('Enter a valid email address')
      return
    }
    if (e === user?.email?.toLowerCase()) {
      setEmailError('You are automatically added as the group creator')
      return
    }
    if (emails.includes(e)) {
      setEmailError('Email already added')
      return
    }
    setEmails([...emails, e])
    setEmailInput('')
    setEmailError('')
  }

  const removeEmail = (email: string) => {
    setEmails(emails.filter((e) => e !== email))
  }

  const onSubmit = async (values: FormValues) => {
    if (!user) return
    setServerError('')

    const { data: group, error: groupErr } = await supabase
      .from('groups')
      .insert({ name: values.name.trim(), created_by: user.id })
      .select()
      .single()

    if (groupErr || !group) {
      setServerError(groupErr?.message || 'Failed to create group')
      return
    }

    const { error: memberErr } = await supabase
      .from('group_members')
      .insert({ group_id: group.id, user_id: user.id })

    if (memberErr) {
      setServerError(memberErr.message)
      return
    }

    const inviterName = profile?.full_name || user.email || 'Your friend'
    const createdInvites: InviteDispatchResult[] = []
    for (const email of emails) {
      try {
        const result = await createAndDispatchGroupInvite({
          groupId: group.id,
          groupName: group.name,
          invitedBy: user.id,
          inviterName,
          email,
        })
        createdInvites.push(result)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error'
        setServerError(`Group created, but failed to invite ${email}: ${msg}`)
        return
      }
    }

    qc.invalidateQueries({ queryKey: ['sidebar-groups'] })
    qc.invalidateQueries({ queryKey: ['dashboard'] })

    if (createdInvites.length > 0) {
      setCreatedGroup({ id: group.id, name: group.name, invites: createdInvites })
    } else {
      navigate(`/groups/${group.id}`)
    }
  }

  const copyLink = async (inv: InviteDispatchResult) => {
    await navigator.clipboard.writeText(inv.link)
    setCopiedEmail(inv.email)
    setTimeout(() => setCopiedEmail(null), 2000)
  }

  if (createdGroup) {
    return (
      <div className="detail-layout">
        <div className="page-header">
          <div className="page-header-inner">
            <div>
              <p className="caption" style={{ marginBottom: 2 }}>Group created</p>
              <h1 className="display-lg">{createdGroup.name}</h1>
            </div>
          </div>
        </div>

        <div className="page-body">
          <div className="card" style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <CheckCircle2 size={20} style={{ color: 'var(--color-success)' }} />
              <h2 className="title-sm" style={{ margin: 0 }}>Invitations processed</h2>
            </div>
            <p className="body-sm text-muted" style={{ marginBottom: 20 }}>
              Registered SplitWise users receive an in-app notification directly. New users receive an email invitation to register and join the group.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {createdGroup.invites.map((inv) => {
                const inviterName = profile?.full_name || user?.email || 'Your friend'
                return (
                  <div
                    key={inv.email}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-hairline)',
                      background: 'var(--color-canvas-soft)',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-ink)', marginBottom: 2 }}>
                        {inv.userName ? `${inv.userName} (${inv.email})` : inv.email}
                      </p>
                      {inv.isRegisteredUser ? (
                        <p className="caption" style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--color-success)' }}>
                          <Bell size={12} />
                          SplitWise user — invited via in-app notification
                        </p>
                      ) : inv.emailSent ? (
                        <p className="caption" style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--color-success)' }}>
                          <Mail size={12} />
                          Email invitation sent — they will join after registering
                        </p>
                      ) : (
                        <p className="caption">
                          Not registered yet — send the email invite or copy the link so they can register and join
                        </p>
                      )}
                    </div>
                    {!inv.isRegisteredUser && (
                      <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => copyLink(inv)}
                          className="btn btn-secondary btn-sm"
                        >
                          {copiedEmail === inv.email ? <Check size={14} /> : <Copy size={14} />}
                          {copiedEmail === inv.email ? 'Copied' : 'Copy link'}
                        </button>
                        {!inv.emailSent && (
                          <a
                            href={buildInviteMailtoHref({ email: inv.email, groupName: createdGroup.name, inviterName, link: inv.link })}
                            className="btn btn-primary btn-sm"
                            style={{ textDecoration: 'none' }}
                          >
                            <Mail size={14} />
                            Send email
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate(`/groups/${createdGroup.id}`)}
            className="btn btn-primary"
          >
            Go to group
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="detail-layout">
      <div className="page-header">
        <div className="page-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button onClick={() => navigate(-1)} className="btn btn-ghost btn-sm" aria-label="Go back">
              <ArrowLeft size={16} />
            </button>
            <div>
              <p className="caption" style={{ marginBottom: 2 }}>New group</p>
              <h1 className="display-lg">Create a group</h1>
            </div>
          </div>
        </div>
      </div>

      <div className="page-body">
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="card" style={{ marginBottom: 20 }}>
            <h2 className="title-sm" style={{ marginBottom: 20 }}>Group details</h2>
            <div style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="group-name">Group name</label>
              <input
                id="group-name"
                type="text"
                className={`input ${errors.name ? 'input-error' : ''}`}
                placeholder="e.g. Goa Trip 2025"
                {...register('name')}
              />
              {errors.name && <p className="form-error">{errors.name.message}</p>}
            </div>
          </div>

          <div className="card" style={{ marginBottom: 24 }}>
            <h2 className="title-sm" style={{ marginBottom: 4 }}>Invite members</h2>
            <p className="body-sm text-muted" style={{ marginBottom: 16 }}>
              Existing SplitWise users receive an in-app notification. New users receive an email invitation to register and join.
            </p>

            <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
              <input
                type="email"
                className="input"
                placeholder="friend@example.com"
                value={emailInput}
                onChange={(e) => { setEmailInput(e.target.value); setEmailError('') }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEmail() } }}
                style={{ flex: 1 }}
              />
              <button type="button" onClick={addEmail} className="btn btn-secondary" style={{ flexShrink: 0 }}>
                <Plus size={16} />
                Add
              </button>
            </div>

            {emailError && <p className="form-error" style={{ marginBottom: 8 }}>{emailError}</p>}

            {emails.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {emails.map((email) => (
                  <div key={email} style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    background: 'var(--color-canvas)', border: '1px solid var(--color-hairline)',
                    borderRadius: 'var(--radius-pill)', padding: '4px 10px 4px 12px',
                    fontSize: 13,
                  }}>
                    <span style={{ color: 'var(--color-ink)' }}>{email}</span>
                    <button
                      type="button"
                      onClick={() => removeEmail(email)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-muted)', display: 'flex', padding: 2 }}
                      aria-label={`Remove ${email}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {serverError && (
            <div style={{
              background: 'var(--color-error-bg)', color: 'var(--color-error)',
              padding: '10px 14px', borderRadius: 'var(--radius-md)',
              fontSize: 14, marginBottom: 20,
            }}>
              {serverError}
            </div>
          )}

          <div style={{ display: 'flex', gap: 12 }}>
            <button type="button" onClick={() => navigate(-1)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
