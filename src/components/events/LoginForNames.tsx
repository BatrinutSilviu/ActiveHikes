import Link from 'next/link'

/** For visitors without an account, under a list that shows them only initials: log in and come back to `path`. */
export default function LoginForNames({ lang, path, label }: { lang: string; path: string; label: string }) {
  return (
    <Link href={`/${lang}/auth/login?callbackUrl=${encodeURIComponent(`/${lang}${path}`)}`}
      className="inline-block py-2.5 text-sm font-medium text-emerald-700 hover:text-emerald-800 underline underline-offset-2">
      {label}
    </Link>
  )
}
