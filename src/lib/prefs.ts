export type ExpiryPreset = 'never' | '1h' | '24h' | '7d' | '30d'

export interface Prefs {
  defaultToken: string
  defaultExpiry: ExpiryPreset
}

const KEY = 'paylink:prefs:v1'
const DEFAULTS: Prefs = { defaultToken: '', defaultExpiry: 'never' }

export function loadPrefs(): Prefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return {
      defaultToken: typeof parsed.defaultToken === 'string' ? parsed.defaultToken : DEFAULTS.defaultToken,
      defaultExpiry: (['never', '1h', '24h', '7d', '30d'] as const).includes(parsed.defaultExpiry as ExpiryPreset) ? (parsed.defaultExpiry as ExpiryPreset) : DEFAULTS.defaultExpiry,
    }
  } catch {
    return DEFAULTS
  }
}

export function savePrefs(prefs: Prefs) {
  localStorage.setItem(KEY, JSON.stringify(prefs))
}
