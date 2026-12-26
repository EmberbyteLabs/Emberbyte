/** The forum is shared across installations. Node IDs only identify local cursors. */
export const PUBLIC = 'emberbyte-main-v1'
export const LOCAL = 'local-v1'
export type ForumId = typeof PUBLIC | typeof LOCAL

export function eventVersion(forum: ForumId): 1 | 2 {
  return forum === PUBLIC ? 2 : 1
}
