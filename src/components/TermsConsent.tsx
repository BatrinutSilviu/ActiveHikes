'use client'

import Link from 'next/link'
import { useDict, useLocale } from '@/hooks/useDict'

const linkCls = 'text-emerald-700 font-medium underline hover:text-emerald-800'

function Tick({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer select-none py-1">
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        className="w-5 h-5 mt-0.5 accent-emerald-600 shrink-0"
      />
      <span className="text-sm text-stone-600">{children}</span>
    </label>
  )
}

/**
 * The tick every sign-up needs: the terms and the self-declaration (health included), both opening in a
 * new tab. With `friend`, a second tick says the signer showed the declaration to the friend they bring.
 */
export default function TermsConsent({ checked, onChange, friend }: {
  checked: boolean
  onChange: (checked: boolean) => void
  friend?: { name: string; checked: boolean; onChange: (checked: boolean) => void }
}) {
  const lang = useLocale()
  const t = useDict().terms.consent
  const open = { target: '_blank', rel: 'noopener noreferrer', onClick: (e: React.MouseEvent) => e.stopPropagation(), className: linkCls }

  return (
    <div className="space-y-1">
      <Tick checked={checked} onChange={onChange}>
        {t.before} <Link href={`/${lang}/terms`} {...open}>{t.termsLink}</Link> {t.and}{' '}
        <Link href={`/${lang}/declaration`} {...open}>{t.declarationLink}</Link> {t.after}
      </Tick>
      {friend && <Tick checked={friend.checked} onChange={friend.onChange}>{t.friend.replace('{name}', () => friend.name)}</Tick>}
    </div>
  )
}
