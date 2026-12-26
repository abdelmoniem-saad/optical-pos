import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../lib/auth'
import { readPhoto } from '../lib/storage'
import { useI18n } from '../i18n/LanguageContext'

type Props = {
  path: string
  className?: string
  thumbnail?: { alt: string; className: string }
  children?: ReactNode
}

// A path or account change must remove the previous link immediately.
// Keep image bytes and object URLs out of the persisted query cache.
export function OrderPhotoLink(props: Props) {
  const { user } = useAuth()
  return user ? <Photo key={JSON.stringify([user.id, props.path])} {...props} /> : null
}

function Photo({ path, className, thumbnail, children }: Props) {
  const { t } = useI18n()
  const [attempt, setAttempt] = useState(0)
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let link: string | undefined
    void readPhoto(path, signal).then(blob => {
      if (signal.aborted) return
      // A blob opened in a new tab shares this app's origin. Never link
      // active documents (including HTML and SVG) as order attachments.
      if (!blob.size || !/^image\/(jpeg|jpg|png|gif|webp|bmp|avif|heic|heif)$/i.test(blob.type)) {
        throw new Error('Photo unavailable')
      }
      link = URL.createObjectURL(blob)
      setUrl(link)
    }).catch(() => { if (!signal.aborted) setUrl(null) })
    return () => {
      controller.abort()
      if (link) URL.revokeObjectURL(link)
    }
  }, [path, attempt])

  if (url === undefined) return <span className="text-xs text-muted">{t('Loading…')}</span>
  if (!url) return <button type="button" className="text-xs text-warning underline"
    onClick={() => { setUrl(undefined); setAttempt(n => n + 1) }}>
    {t('Photo unavailable')} · {t('Retry')}
  </button>
  return <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
    {thumbnail && <img src={url} alt={thumbnail.alt} className={thumbnail.className} onError={() => setUrl(null)} />}
    {children}
  </a>
}
