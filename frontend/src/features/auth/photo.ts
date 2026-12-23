import { useQuery } from '@tanstack/react-query'
import { http } from '@/lib/api'
import type { Me } from './types'

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png']

/** Whose photo: the signed-in user's own ("me") or another user's id (needs users.view). */
export type PhotoOwner = 'me' | number

const photoUrl = (owner: PhotoOwner) => (owner === 'me' ? '/auth/me/photo/' : `/users/${owner}/photo/`)

/** A client-side check before upload; the server repeats every check. */
export function checkPhoto(file: File): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return 'Choose a JPEG or PNG photo.'
  if (file.size > PHOTO_MAX_BYTES) return 'The photo is larger than 5 MB.'
  return null
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the photo'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Photos are private, so they are fetched with the session (not a plain <img src>). The version
 * (when the photo last changed) is part of the key, so a new photo is fetched once and then reused.
 */
export function usePhoto(owner: PhotoOwner, version: string | null | undefined): string | null {
  const query = useQuery({
    queryKey: ['photo', owner, version],
    queryFn: async () => {
      const response = await http.get<Blob>(photoUrl(owner), { responseType: 'blob' })
      return toDataUrl(response.data)
    },
    enabled: !!version,
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: false,
  })
  return version ? (query.data ?? null) : null
}

export const photoApi = {
  upload: async (file: File) => {
    const body = new FormData()
    body.append('photo', file)
    const response = await http.put<{ data: Me }>('/auth/me/photo/', body)
    return response.data.data
  },
  remove: async () => (await http.delete<{ data: Me }>('/auth/me/photo/')).data.data,
}
