import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { EVENTS, metaEvents } from '../src/events'

const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [])

test('every event the plugin names is declared, with words a person can read', () => {
    assert.deepEqual(metaEvents.map((event) => event.name), Object.values(EVENTS))
    for (const event of metaEvents) assert.ok(event.label && event.meaning, event.name)
})

test('no event name is written anywhere but in events.ts, so none is raised undeclared', () => {
    const written = sources(join(__dirname, '..', 'src'))
        .filter((file) => !file.endsWith(join('src', 'events.ts')))
        .flatMap((file) => readFileSync(file, 'utf8').split('\n').filter((line) => Object.values(EVENTS).some((name) => line.includes(`'${name}'`))).map((line) => `${file}: ${line.trim()}`))
    assert.deepEqual(written, [])
})
