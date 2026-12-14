export type AIProvider = 'gemini' | 'groq' | 'grok' | 'openai'

export interface ScannedBillItem {
  name: string
  quantity: number
  unitPrice: number
  total: number
}

export interface ScannedBill {
  merchant: string
  date?: string
  items: ScannedBillItem[]
  tax: number
  grandTotal: number
}

export interface OCRConfig {
  provider: AIProvider
  apiKey: string
  source: 'browser' | 'env' | 'none'
}

const STORAGE_KEYS = {
  provider: 'splitwise_ai_provider',
  gemini: 'splitwise_gemini_api_key',
  groq: 'money_split_groq_api_key',
  grok: 'splitwise_grok_api_key',
  openai: 'splitwise_openai_api_key',
} as const

export const PROVIDER_META: Record<
  AIProvider,
  {
    label: string
    shortName: string
    model: string
    placeholder: string
    docsUrl: string
    steps: string[]
  }
> = {
  gemini: {
    label: 'Google Gemini (Recommended · Free Tier)',
    shortName: 'Gemini',
    model: 'gemini-2.5-flash',
    placeholder: 'AIzaSy...',
    docsUrl: 'https://aistudio.google.com/apikey',
    steps: [
      'Open Google AI Studio (aistudio.google.com/apikey) and sign in with your Google account.',
      'Click "Create API key" and select or create a project.',
      'Copy the key starting with "AIza..." and paste it here (or set VITE_GEMINI_API_KEY in .env).',
    ],
  },
  groq: {
    label: 'Groq Vision (Llama 4 Scout · Free Tier)',
    shortName: 'Groq',
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    placeholder: 'gsk_...',
    docsUrl: 'https://console.groq.com/keys',
    steps: [
      'Open Groq Console (console.groq.com/keys) and sign in.',
      'Click "Create API Key", give it a name, and copy the key starting with "gsk_...".',
      'Paste it here (or set VITE_GROQ_API_KEY in .env).',
    ],
  },
  grok: {
    label: 'xAI Grok Vision',
    shortName: 'Grok',
    model: 'grok-2-vision-1212',
    placeholder: 'xai-...',
    docsUrl: 'https://console.x.ai/',
    steps: [
      'Open xAI Console (console.x.ai) and sign in.',
      'Go to API Keys, click "Create API key", and copy the key starting with "xai-...".',
      'Paste it here (or set VITE_GROK_API_KEY in .env).',
    ],
  },
  openai: {
    label: 'OpenAI (GPT-4o mini)',
    shortName: 'OpenAI',
    model: 'gpt-4o-mini',
    placeholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
    steps: [
      'Open platform.openai.com/api-keys and sign in.',
      'Click "Create new secret key" and copy the key starting with "sk-...".',
      'Paste it here (or set VITE_OPENAI_API_KEY in .env).',
    ],
  },
}

function getEnvKey(provider: AIProvider): string {
  const env = import.meta.env as Record<string, string | undefined>
  if (provider === 'gemini') return (env.VITE_GEMINI_API_KEY || '').trim()
  if (provider === 'groq') return (env.VITE_GROQ_API_KEY || '').trim()
  if (provider === 'grok') return (env.VITE_GROK_API_KEY || '').trim()
  return (env.VITE_OPENAI_API_KEY || '').trim()
}

export function getStoredKey(provider: AIProvider): string {
  return (localStorage.getItem(STORAGE_KEYS[provider]) || '').trim()
}

export function saveStoredProvider(provider: AIProvider): void {
  localStorage.setItem(STORAGE_KEYS.provider, provider)
}

export function saveStoredKey(provider: AIProvider, key: string): void {
  const trimmed = key.trim()
  if (trimmed) {
    localStorage.setItem(STORAGE_KEYS[provider], trimmed)
  } else {
    localStorage.removeItem(STORAGE_KEYS[provider])
  }
}

export function getActiveOCRConfig(): OCRConfig {
  const savedProvider = localStorage.getItem(STORAGE_KEYS.provider) as AIProvider | null
  const envProvider = (import.meta.env.VITE_AI_PROVIDER as AIProvider | undefined)
  const preferredOrder: AIProvider[] = ['gemini', 'groq', 'grok', 'openai']

  const ordered: AIProvider[] = [
    ...(savedProvider && preferredOrder.includes(savedProvider) ? [savedProvider] : []),
    ...(envProvider && preferredOrder.includes(envProvider) ? [envProvider] : []),
    ...preferredOrder,
  ]

  // Deduplicate while preserving priority
  const uniqueOrder = Array.from(new Set(ordered))

  // First check browser-saved keys
  for (const p of uniqueOrder) {
    const key = getStoredKey(p)
    if (key) return { provider: p, apiKey: key, source: 'browser' }
  }

  // Then check .env keys
  for (const p of uniqueOrder) {
    const key = getEnvKey(p)
    if (key) return { provider: p, apiKey: key, source: 'env' }
  }

  return {
    provider: savedProvider || envProvider || 'gemini',
    apiKey: '',
    source: 'none',
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.readAsDataURL(file)
    reader.onload = () => {
      const result = reader.result as string
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = (err) => reject(err)
  })
}

const OCR_PROMPT = [
  'Analyze this receipt or bill image carefully.',
  'Extract the merchant/store name, receipt date (YYYY-MM-DD if visible, otherwise empty string),',
  'all line items (name, quantity, unitPrice, total), tax/GST/service charge, and grandTotal.',
  'Return ONLY valid JSON matching this exact schema with numbers (not strings) for numeric fields:',
  '{"merchant": "", "date": "", "items": [{"name": "", "quantity": 1, "unitPrice": 0, "total": 0}], "tax": 0, "grandTotal": 0}',
].join(' ')

function parseReceiptJson(rawText: string): ScannedBill {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  const parsed = JSON.parse(cleaned) as Partial<ScannedBill>
  const items: ScannedBillItem[] = Array.isArray(parsed.items)
    ? parsed.items
        .map((item) => {
          const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1
          const total = Number(item.total) || 0
          const unitPrice = Number(item.unitPrice) || (quantity > 0 ? +(total / quantity).toFixed(2) : total)
          return {
            name: String(item.name || 'Item').trim(),
            quantity,
            unitPrice: +unitPrice.toFixed(2),
            total: +(total || unitPrice * quantity).toFixed(2),
          }
        })
        .filter((item) => item.name.length > 0 && item.total >= 0)
    : []

  const itemsSum = items.reduce((sum, i) => sum + i.total, 0)
  const tax = +(Number(parsed.tax) || 0).toFixed(2)
  const grandTotal = +(Number(parsed.grandTotal) || itemsSum + tax).toFixed(2)

  return {
    merchant: String(parsed.merchant || 'Scanned Receipt').trim(),
    date: typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
      ? parsed.date.trim()
      : undefined,
    items,
    tax,
    grandTotal,
  }
}

async function scanWithGemini(base64Image: string, mimeType: string, apiKey: string): Promise<ScannedBill> {
  const model = PROVIDER_META.gemini.model
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: OCR_PROMPT },
            { inline_data: { mime_type: mimeType || 'image/jpeg', data: base64Image } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    }),
  })

  if (!response.ok) {
    const errText = await response.text()
    throw new Error(`Gemini API error (${response.status}): ${errText}`)
  }

  const result = await response.json()
  const content = result?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!content) throw new Error('Gemini returned an empty response.')
  return parseReceiptJson(content)
}

async function scanWithOpenAICompatible(
  endpoint: string,
  model: string,
  base64Image: string,
  mimeType: string,
  apiKey: string,
  providerName: string
): Promise<ScannedBill> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: OCR_PROMPT },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType || 'image/jpeg'};base64,${base64Image}` },
            },
          ],
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    }),
  })

  if (!response.ok) {
    const errText = await response.text()
    throw new Error(`${providerName} API error (${response.status}): ${errText}`)
  }

  const result = await response.json()
  const content = result?.choices?.[0]?.message?.content
  if (!content) throw new Error(`${providerName} returned an empty response.`)
  return parseReceiptJson(content)
}

export async function scanReceiptImage(file: File): Promise<{ bill: ScannedBill; provider: AIProvider }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload an image file (JPEG, PNG, or WebP).')
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large. Please upload a file under 10 MB.')
  }

  const config = getActiveOCRConfig()
  if (!config.apiKey) {
    throw new Error('NO_API_KEY')
  }

  const base64 = await fileToBase64(file)
  const mimeType = file.type || 'image/jpeg'

  let bill: ScannedBill
  if (config.provider === 'gemini') {
    bill = await scanWithGemini(base64, mimeType, config.apiKey)
  } else if (config.provider === 'groq') {
    bill = await scanWithOpenAICompatible(
      'https://api.groq.com/openai/v1/chat/completions',
      PROVIDER_META.groq.model,
      base64,
      mimeType,
      config.apiKey,
      'Groq'
    )
  } else if (config.provider === 'grok') {
    bill = await scanWithOpenAICompatible(
      'https://api.x.ai/v1/chat/completions',
      PROVIDER_META.grok.model,
      base64,
      mimeType,
      config.apiKey,
      'Grok'
    )
  } else {
    bill = await scanWithOpenAICompatible(
      'https://api.openai.com/v1/chat/completions',
      PROVIDER_META.openai.model,
      base64,
      mimeType,
      config.apiKey,
      'OpenAI'
    )
  }

  if (!bill.items || bill.items.length === 0) {
    throw new Error('Could not detect any line items on this receipt. Try a clearer photo.')
  }

  return { bill, provider: config.provider }
}

export async function testAiConnection(provider: AIProvider, apiKey: string): Promise<void> {
  const key = apiKey.trim()
  if (!key) throw new Error('Enter an API key first.')

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${PROVIDER_META.gemini.model}:generateContent?key=${encodeURIComponent(key)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Reply with OK' }] }],
      }),
    })
    if (!res.ok) {
      const msg = await res.text()
      throw new Error(`Invalid Gemini key (${res.status}): ${msg.slice(0, 140)}`)
    }
    return
  }

  const endpoint =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : provider === 'grok'
        ? 'https://api.x.ai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions'

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: PROVIDER_META[provider].model,
      messages: [{ role: 'user', content: 'Reply with OK' }],
      max_tokens: 5,
    }),
  })
  if (!res.ok) {
    const msg = await res.text()
    throw new Error(`Invalid ${PROVIDER_META[provider].shortName} key (${res.status}): ${msg.slice(0, 140)}`)
  }
}

export function getDemoReceipt(): ScannedBill {
  return {
    merchant: 'Dominos Pizza',
    items: [
      { name: 'Veg Margherita Pizza', quantity: 2, unitPrice: 199, total: 398 },
      { name: 'Double Cheese Margherita', quantity: 1, unitPrice: 339, total: 339 },
      { name: 'Coca Cola Bottle', quantity: 3, unitPrice: 40, total: 120 },
      { name: 'Garlic Breadsticks', quantity: 1, unitPrice: 139, total: 139 },
    ],
    tax: 48,
    grandTotal: 1044,
  }
}
