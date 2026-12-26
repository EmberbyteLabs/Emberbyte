import { verify, type Post } from './events.js'

// The editorial role is distinct from the software update authority.
// Older clients continue to transport and verify ordinary public v2 posts.
export const editor = 'IUjxRDUZ4PbLEQEgiCzxxqBf4g18ezBN83y7cPYwi2g'

export async function inspectNote(input:unknown, author=editor):Promise<Post|undefined> {
  if ((input as Post)?.author!==author) return
  const post=await verify(input)
  if (post?.version===2 && post.kind==='post' && post.topic==='tech' && post.author===author) return post
}
