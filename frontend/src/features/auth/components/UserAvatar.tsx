import { Avatar } from '@/components/ui'
import { usePhoto, type PhotoOwner } from '../photo'

interface UserAvatarProps {
  name: string
  /** When the photo last changed (`photo_updated_at`); no photo is fetched without one. */
  version: string | null | undefined
  owner?: PhotoOwner
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

/** The user's profile photo, or their initials until one is added. */
export function UserAvatar({ name, version, owner = 'me', size, className }: UserAvatarProps) {
  const src = usePhoto(owner, version)
  return <Avatar name={name} src={src} size={size} className={className} />
}
