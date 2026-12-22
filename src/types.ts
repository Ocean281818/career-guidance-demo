export type UserRole = 'student' | 'teacher' | 'admin'

export type SessionUser = {
  name: string
  role: UserRole
}
