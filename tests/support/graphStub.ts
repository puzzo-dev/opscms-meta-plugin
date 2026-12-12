import { after, before, beforeEach } from 'node:test'

/**
 * Meta's Graph API, answered here: `answers` is matched by a part of the address (the first entry whose key the address holds wins), and every call is kept.
 * A test file calls `useStubbedGraph()` once.
 */
export interface Call { url: string; method: string; body: string }
export const calls: Call[] = []
export const answers = new Map<string, (call: Call) => Response>()
export const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export function useStubbedGraph(): void {
    const realFetch = globalThis.fetch
    before(() => {
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const call: Call = { url: String(input), method: init?.method ?? 'GET', body: String(init?.body ?? '') }
            calls.push(call)
            for (const [part, answer] of answers) if (call.url.includes(part)) return answer(call)
            return json({ error: { message: `no answer for ${call.url}` } }, 404)
        }) as typeof fetch
    })
    after(() => {
        globalThis.fetch = realFetch
    })
    beforeEach(() => {
        calls.length = 0
        answers.clear()
    })
}
