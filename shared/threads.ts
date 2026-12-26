import type { Entry, Post, Reply } from './events.js'

export interface Thread {
  post: Post
  replies: Reply[]
  likes: Set<string>
  score: number
}

// Deterministic ordering also resolves simultaneous like/unlike actions.
function chronological(a: Entry, b: Entry) {
  return a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** A thread is a local view over an unordered, grow-only set of verified events. */
export function threadsOf(events: Iterable<Entry>, now = Date.now()): Thread[] {
  const eventsById = new Map<string, Entry>()
  for (const event of events) eventsById.set(event.id, event)
  const threads = new Map<string, Thread>()
  for (const event of eventsById.values()) {
    if (event.kind === 'post') {
      threads.set(event.id, { post: event, replies: [], likes: new Set(), score: 0 })
    }
  }
  const votes = new Map<string, Entry>()
  for (const event of eventsById.values()) {
    if (event.kind === 'post') continue
    const thread = threads.get(event.target)
    if (!thread) continue // A reply can arrive before its parent. Rebuild on the next merge.
    if (event.kind === 'reply') thread.replies.push(event)
    else {
      const key = event.target + ':' + event.author
      const previous = votes.get(key)
      if (!previous || chronological(previous, event) < 0) votes.set(key, event)
    }
  }
  for (const vote of votes.values()) {
    if (vote.kind === 'like') threads.get(vote.target)?.likes.add(vote.author)
  }
  for (const t of threads.values()) {
    t.replies.sort(chronological)
    const participants = new Set(t.replies.map(r => r.author))
    participants.delete(t.post.author)
    const votesByOthers = t.likes.size - Number(t.likes.has(t.post.author))
    const age = Math.max(0, now - t.post.created) / 3_600_000
    t.score = (1 + votesByOthers + 2 * participants.size) / (age + 2) ** 1.3
  }
  return Array.from(threads.values())
}

export function ranked(threads: Thread[], order: 'hot' | 'new') {
  return threads.slice().sort((a, b) =>
    (order === 'hot' ? b.score - a.score : 0) || chronological(b.post, a.post))
}
