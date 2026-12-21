export interface AppNotification {
  id: number
  category: 'SYSTEM' | 'ACCOUNT' | 'SECURITY'
  title: string
  body: string
  link: string
  is_read: boolean
  read_at: string | null
  created_at: string
}
