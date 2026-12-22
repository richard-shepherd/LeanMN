/**
 * Asks the extension for things that take an answer, such as Lean's hover info (`Requests` in `messages.ts`). Every
 * request ends: with its answer, with an error from the extension, or with one here if no answer comes in time. An answer
 * that comes after that is ignored.
 */
import type { Ask, FromPage, Requests, ToPage } from '../src/messages.ts'

/** Long enough for Lean on a slow file, as it's only there so that nothing waits for ever. */
export const ANSWER_WAIT_MS = 30_000

/** No answer came in time. What was asked for may still be done. */
export class NoAnswer extends Error {
  constructor() {
    super('No answer came. Try again in a moment.')
  }
}

/** What `promise` gives, or a `NoAnswer` error if it takes too long. */
export function inTime<T>(promise: Promise<T>, ms = ANSWER_WAIT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new NoAnswer()), ms)))
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

export class Asker {
  private readonly post: (message: FromPage & { type: 'ask' }) => void
  /** The requests without an answer yet, by id. */
  private readonly waiting = new Map<number, { resolve(answer: unknown): void; reject(error: Error): void }>()
  private nextId = 0

  constructor(post: (message: FromPage & { type: 'ask' }) => void) {
    this.post = post
  }

  ask<K extends keyof Requests>(kind: K, params: Requests[K]['params']): Promise<Requests[K]['answer']> {
    const id = this.nextId++
    const answer = new Promise<unknown>((resolve, reject) => this.waiting.set(id, { resolve, reject }))
    this.post({ type: 'ask', id, ask: { kind, params } as Ask })
    return inTime(answer).finally(() => this.waiting.delete(id)) as Promise<Requests[K]['answer']>
  }

  answered(message: ToPage & { type: 'answer' | 'failed' }) {
    const request = this.waiting.get(message.id)
    if (message.type === 'answer') request?.resolve(message.answer)
    else request?.reject(new Error(message.problem))
  }
}
