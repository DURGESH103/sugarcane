import { Camera, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, useToast } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { UserAvatar } from '@/features/auth/components/UserAvatar'
import { checkPhoto, photoApi, PHOTO_TYPES } from '@/features/auth/photo'
import { ApiError } from '@/lib/api'

/** Add, change or remove the signed-in user's own profile photo. */
export function ProfilePhoto() {
  const user = useCurrentUser()
  const { setUser } = useAuth()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const hasPhoto = !!user.photo_updated_at

  const run = async (kind: 'upload' | 'remove', action: () => Promise<typeof user>, done: string) => {
    setBusy(kind)
    setError(null)
    try {
      setUser(await action())
      toast.success(done)
    } catch (e) {
      const apiError = ApiError.from(e)
      setError(apiError.fields.photo?.[0] ?? apiError.message)
    } finally {
      setBusy(null)
    }
  }

  const choose = (file: File | undefined) => {
    if (input.current) input.current.value = ''
    if (!file) return
    const problem = checkPhoto(file)
    if (problem) return setError(problem)
    void run('upload', () => photoApi.upload(file), hasPhoto ? 'Photo changed' : 'Photo added')
  }

  return (
    <div className="flex flex-col items-center">
      <UserAvatar name={user.full_name} version={user.photo_updated_at} size="xl" />
      <input
        ref={input}
        id="profile-photo"
        type="file"
        accept={PHOTO_TYPES.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-label="Profile photo file"
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button
          size="sm"
          variant="outline"
          icon={<Camera className="size-4" />}
          loading={busy === 'upload'}
          disabled={!!busy}
          aria-describedby="profile-photo-hint"
          onClick={() => input.current?.click()}
        >
          {hasPhoto ? 'Change photo' : 'Add photo'}
        </Button>
        {hasPhoto && (
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 className="size-4" />}
            loading={busy === 'remove'}
            disabled={!!busy}
            onClick={() => void run('remove', photoApi.remove, 'Photo removed')}
          >
            Remove
          </Button>
        )}
      </div>
      <p id="profile-photo-hint" className="mt-2 text-xs text-slate-500">
        JPEG or PNG, up to 5 MB.
      </p>
      {error && (
        <p role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
