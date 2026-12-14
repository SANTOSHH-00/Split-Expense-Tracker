import React, { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { supabase } from '../supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { getInitials } from '../utils/formatters'
import { UserCircle2, Sun, Moon, Sparkles, Eye, EyeOff, CheckCircle2, AlertCircle, ExternalLink, HelpCircle } from 'lucide-react'
import {
  type AIProvider,
  PROVIDER_META,
  getActiveOCRConfig,
  getStoredKey,
  saveStoredKey,
  saveStoredProvider,
  testAiConnection,
} from '../utils/ocr'

const profileSchema = z.object({
  full_name: z.string().min(2, 'Name must be at least 2 characters').max(80),
  upi_id: z.string().max(100).optional().or(z.literal('')),
})

const passwordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirm: z.string(),
}).refine(d => d.password === d.confirm, { message: 'Passwords do not match', path: ['confirm'] })

type ProfileValues = z.infer<typeof profileSchema>
type PasswordValues = z.infer<typeof passwordSchema>

export function AccountSettings() {
  const { user, profile, signOut, refreshProfile } = useAuth()
  const qc = useQueryClient()
  const [toast, setToast] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const activeConfig = getActiveOCRConfig()
  const [aiProvider, setAiProvider] = useState<AIProvider>(activeConfig.provider)
  const [aiKey, setAiKey] = useState(() => getStoredKey(activeConfig.provider))
  const [showAiKey, setShowAiKey] = useState(false)
  const [testingKey, setTestingKey] = useState(false)
  const [keyTestResult, setKeyTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [showKeyGuide, setShowKeyGuide] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    values: { 
      full_name: profile?.full_name || '',
      upi_id: profile?.upi_id || '',
    },
  })

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
  })

  const onProfileSave = async (values: ProfileValues) => {
    setErrorMsg('')
    const userId = profile?.id || user?.id
    if (!userId) {
      setErrorMsg('User session not found. Please sign in again.')
      return
    }
    const trimmedUpi = values.upi_id?.trim() || null
    const { error } = profile
      ? await supabase
          .from('users')
          .update({
            full_name: values.full_name.trim(),
            upi_id: trimmedUpi,
          })
          .eq('id', userId)
      : await supabase
          .from('users')
          .upsert({
            id: userId,
            email: user?.email || '',
            full_name: values.full_name.trim(),
            upi_id: trimmedUpi,
          })

    if (error) {
      setErrorMsg(error.message)
      return
    }
    await refreshProfile()
    qc.invalidateQueries()
    showToast('Profile updated')
  }

  const onPasswordChange = async (values: PasswordValues) => {
    setErrorMsg('')
    const { error } = await supabase.auth.updateUser({ password: values.password })
    if (error) {
      setErrorMsg(error.message)
      return
    }
    passwordForm.reset()
    showToast('Password changed')
  }

  const handleProviderChange = (nextProvider: AIProvider) => {
    setAiProvider(nextProvider)
    setAiKey(getStoredKey(nextProvider))
    setKeyTestResult(null)
    saveStoredProvider(nextProvider)
  }

  const handleSaveAiKey = () => {
    saveStoredProvider(aiProvider)
    saveStoredKey(aiProvider, aiKey)
    setAiKey(aiKey.trim())
    setKeyTestResult(null)
    showToast(`${PROVIDER_META[aiProvider].shortName} API key saved`)
  }

  const handleTestAiKey = async () => {
    const keyToTest = aiKey.trim() || (activeConfig.provider === aiProvider ? activeConfig.apiKey : '')
    setTestingKey(true)
    setKeyTestResult(null)
    try {
      await testAiConnection(aiProvider, keyToTest)
      setKeyTestResult({ ok: true, msg: `${PROVIDER_META[aiProvider].shortName} key verified and ready for OCR!` })
    } catch (err) {
      setKeyTestResult({ ok: false, msg: err instanceof Error ? err.message : 'Verification failed' })
    } finally {
      setTestingKey(false)
    }
  }

  return (
    <div>
      <div className="page-header">
        <div className="page-header-inner">
          <div>
            <p className="caption" style={{ marginBottom: 2 }}>Settings</p>
            <h1 className="display-lg">Your account</h1>
          </div>
        </div>
      </div>

      <div className="page-body">
        {errorMsg && (
          <div style={{
            background: 'var(--color-error-bg)', color: 'var(--color-error)',
            padding: '10px 14px', borderRadius: 'var(--radius-md)',
            fontSize: 14, marginBottom: 20,
          }}>
            {errorMsg}
          </div>
        )}
        <div className="settings-grid">
          {/* Left Column: Profile & Password */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* Avatar / Profile info */}
            <div className="card" style={{ padding: '24px 28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
                <div className="avatar avatar-lg" style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)', fontSize: 20 }}>
                  {profile?.full_name ? getInitials(profile.full_name) : <UserCircle2 size={24} />}
                </div>
                <div>
                  <p className="title-sm">{profile?.full_name || user?.email || 'Your account'}</p>
                  <p className="caption">{profile?.email || user?.email || ''}</p>
                </div>
              </div>

              <h2 className="title-sm" style={{ marginBottom: 16 }}>Profile details</h2>
              <form onSubmit={profileForm.handleSubmit(onProfileSave)}>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" htmlFor="account-name">Full name</label>
                  <input id="account-name" type="text" className="input" {...profileForm.register('full_name')} />
                  {profileForm.formState.errors.full_name && (
                    <p className="form-error">{profileForm.formState.errors.full_name.message}</p>
                  )}
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" htmlFor="account-upi">UPI ID (for receiving payments)</label>
                  <input id="account-upi" type="text" className="input mono" placeholder="e.g. name@upi" {...profileForm.register('upi_id')} />
                  {profileForm.formState.errors.upi_id && (
                    <p className="form-error">{profileForm.formState.errors.upi_id.message}</p>
                  )}
                </div>
                <button type="submit" className="btn btn-secondary" disabled={profileForm.formState.isSubmitting}>
                  {profileForm.formState.isSubmitting ? 'Saving…' : 'Save profile'}
                </button>
              </form>
            </div>

            {/* Password */}
            <div className="card">
              <h2 className="title-sm" style={{ marginBottom: 16 }}>Change password</h2>
              <form onSubmit={passwordForm.handleSubmit(onPasswordChange)}>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" htmlFor="account-pw">New password</label>
                  <input id="account-pw" type="password" className="input" placeholder="At least 8 characters" {...passwordForm.register('password')} />
                  {passwordForm.formState.errors.password && (
                    <p className="form-error">{passwordForm.formState.errors.password.message}</p>
                  )}
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" htmlFor="account-pw-confirm">Confirm password</label>
                  <input id="account-pw-confirm" type="password" className="input" placeholder="Re-enter password" {...passwordForm.register('confirm')} />
                  {passwordForm.formState.errors.confirm && (
                    <p className="form-error">{passwordForm.formState.errors.confirm.message}</p>
                  )}
                </div>
                <button type="submit" className="btn btn-secondary" disabled={passwordForm.formState.isSubmitting}>
                  {passwordForm.formState.isSubmitting ? 'Updating…' : 'Change password'}
                </button>
              </form>
            </div>
          </div>

          {/* Right Column: AI OCR, Appearance & Session */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* AI Receipt OCR Key */}
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={16} style={{ color: 'var(--color-primary)' }} />
                  <h2 className="title-sm" style={{ margin: 0 }}>AI Receipt OCR</h2>
                </div>
                <span className="badge" style={{
                  fontSize: 11,
                  background: activeConfig.source !== 'none' ? 'var(--color-success-bg)' : 'var(--color-canvas-soft-2)',
                  color: activeConfig.source !== 'none' ? 'var(--color-success)' : 'var(--color-muted)',
                }}>
                  {activeConfig.source === 'browser'
                    ? `${PROVIDER_META[activeConfig.provider].shortName} · Browser`
                    : activeConfig.source === 'env'
                      ? `${PROVIDER_META[activeConfig.provider].shortName} · .env`
                      : 'Demo Mode'}
                </span>
              </div>
              <p className="body-sm text-muted" style={{ marginBottom: 14 }}>
                Connect any AI vision API key to automatically extract items, prices, and tax from uploaded receipt photos. Keys stay locally in your browser.
              </p>

              <div style={{ marginBottom: 12 }}>
                <label className="form-label" htmlFor="ai-provider-select">AI Provider</label>
                <select
                  id="ai-provider-select"
                  className="input"
                  value={aiProvider}
                  onChange={e => handleProviderChange(e.target.value as AIProvider)}
                >
                  {(Object.keys(PROVIDER_META) as AIProvider[]).map(p => (
                    <option key={p} value={p}>{PROVIDER_META[p].label}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: 12 }}>
                <label className="form-label" htmlFor="ai-api-key-input">
                  {PROVIDER_META[aiProvider].shortName} API Key
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <input
                      id="ai-api-key-input"
                      type={showAiKey ? 'text' : 'password'}
                      className="input mono"
                      placeholder={PROVIDER_META[aiProvider].placeholder}
                      value={aiKey}
                      onChange={e => { setAiKey(e.target.value); setKeyTestResult(null) }}
                      style={{ paddingRight: 36 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAiKey(v => !v)}
                      aria-label={showAiKey ? 'Hide API key' : 'Show API key'}
                      style={{
                        position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-muted)',
                        display: 'flex', alignItems: 'center', padding: 4,
                      }}
                    >
                      {showAiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSaveAiKey}
                  >
                    Save
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleTestAiKey}
                    disabled={testingKey}
                  >
                    {testingKey ? 'Testing…' : 'Test Connection'}
                  </button>
                  {aiKey && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--color-error)' }}
                      onClick={() => {
                        setAiKey('')
                        saveStoredKey(aiProvider, '')
                        setKeyTestResult(null)
                        showToast('API key cleared')
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowKeyGuide(v => !v)}
                  style={{ fontSize: 12 }}
                >
                  <HelpCircle size={13} />
                  {showKeyGuide ? 'Hide guide' : 'How to get a key?'}
                </button>
              </div>

              {keyTestResult && (
                <div style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: keyTestResult.ok ? 'var(--color-success-bg)' : 'var(--color-error-bg)',
                  color: keyTestResult.ok ? 'var(--color-success)' : 'var(--color-error)',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  {keyTestResult.ok ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                  <span>{keyTestResult.msg}</span>
                </div>
              )}

              {showKeyGuide && (
                <div style={{
                  marginTop: 14,
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-canvas-soft-2)',
                  border: '1px solid var(--color-hairline)',
                  fontSize: 12,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontWeight: 600, color: 'var(--color-ink)' }}>
                      Getting a {PROVIDER_META[aiProvider].shortName} API Key
                    </span>
                    <a
                      href={PROVIDER_META[aiProvider].docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--color-primary)', fontWeight: 500, textDecoration: 'none' }}
                    >
                      Open Console <ExternalLink size={12} />
                    </a>
                  </div>
                  <ol style={{ paddingLeft: 16, margin: 0, display: 'flex', flexDirection: 'column', gap: 4, color: 'var(--color-body)' }}>
                    {PROVIDER_META[aiProvider].steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            {/* Appearance */}
            <AppearanceCard />

            {/* Sign out */}
            <div className="card">
              <h2 className="title-sm" style={{ marginBottom: 8 }}>Session</h2>
              <p className="body-sm text-muted" style={{ marginBottom: 16 }}>
                Sign out of your account on this device.
              </p>
              <button onClick={signOut} className="btn btn-danger">Sign out</button>
            </div>
          </div>
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

// ─── Appearance Card ──────────────────────────────────────────────────────────
function AppearanceCard() {
  const [localTheme, setLocalTheme] = useState<'light' | 'dark' | 'system'>(() => {
    const stored = localStorage.getItem('splitapp-theme')
    if (!stored) return 'system'
    return stored as 'light' | 'dark'
  })

  const applyTheme = (t: 'light' | 'dark' | 'system') => {
    setLocalTheme(t)
    if (t === 'system') {
      localStorage.removeItem('splitapp-theme')
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
    } else {
      localStorage.setItem('splitapp-theme', t)
      document.documentElement.setAttribute('data-theme', t)
    }
  }

  const options: { value: 'light' | 'dark' | 'system'; label: string; icon: React.ReactNode }[] = [
    { value: 'light', label: 'Light', icon: <Sun size={16} /> },
    { value: 'dark', label: 'Dark', icon: <Moon size={16} /> },
    { value: 'system', label: 'System', icon: <span style={{ fontSize: 14 }}>⚙️</span> },
  ]

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h2 className="title-sm" style={{ marginBottom: 4 }}>Appearance</h2>
      <p className="body-sm text-muted" style={{ marginBottom: 16 }}>
        Choose your preferred colour scheme.
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        {options.map((opt) => {
          const isActive = localTheme === opt.value
          return (
            <button
              key={opt.value}
              onClick={() => applyTheme(opt.value)}
              id={`theme-${opt.value}-btn`}
              style={{
                flex: 1,
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
                padding: '14px 10px',
                borderRadius: 'var(--radius-md)',
                border: isActive ? '2px solid var(--color-primary)' : '1px solid var(--color-hairline)',
                background: isActive ? 'var(--color-canvas-soft-2)' : 'var(--color-surface-card)',
                cursor: 'pointer',
                color: isActive ? 'var(--color-primary)' : 'var(--color-body)',
                transition: 'all 120ms',
              }}
            >
              {opt.icon}
              <span style={{ fontSize: 13, fontWeight: isActive ? 600 : 400 }}>{opt.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
