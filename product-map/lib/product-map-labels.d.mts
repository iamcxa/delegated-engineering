export type ProductMapLocale = 'zh-TW' | 'en'

export const SUPPORTED_LOCALES: readonly ProductMapLocale[]

export const LANGUAGE_OPTIONS: readonly { readonly locale: 'zh-tw' | 'en'; readonly label: string }[]

export const LABELS: Record<string, Record<ProductMapLocale, string>>

export type LabelKey = string

export function normalizeLocale(locale?: string | null): ProductMapLocale

export function t(key: LabelKey, values?: Record<string, string | number | undefined>, locale?: string | null): string

export function cardTypeLabel(cardType?: string | null, locale?: string | null): string

export type ProjectedWarning = {
  code: 'slice-owner-count' | 'slice-milestone-mismatch'
  slice: string
  owners: string[]
  message?: string
}

export function formatWarningInfo(warning?: ProjectedWarning | string | null, locale?: string | null): string

export function formatProductMapError(
  code?: string | null,
  params?: Record<string, string | number | undefined>,
  fallbackMessage?: string,
  locale?: string | null,
): string
