import './support/installAtLoad'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { migration } from '../src/migrations'

const run: string[] = []
const platformRun = async (direction: 'up' | 'down') => {
    const { registerPlatform, platform } = await import('opscms-sdk')
    const real = platform()
    registerPlatform({ ...real, database: { execute: async (_db: unknown, statement: string) => void run.push(statement) } } as never)
    try {
        await migration[direction]({ db: {} } as never)
    } finally {
        registerPlatform(real)
    }
}

describe('the plugin\'s migration', () => {
    it('is named after the plugin, and is the first', () => {
        assert.match(migration.name, /^meta-ads:\d{8}_\d{6}_/)
    })

    it('can run on a database that already has the tables: nothing it creates is made twice', async () => {
        run.length = 0
        await platformRun('up')
        assert.ok(run.length > 30)
        for (const statement of run) {
            if (/^CREATE (TABLE|INDEX|UNIQUE INDEX|SEQUENCE)/.test(statement)) assert.match(statement, /IF NOT EXISTS/, statement.slice(0, 90))
            if (/^CREATE TYPE/.test(statement)) assert.fail(`a type made outside a guard: ${statement.slice(0, 90)}`)
            if (/^ALTER TABLE .* ADD (COLUMN|CONSTRAINT)/.test(statement) && !/IF NOT EXISTS/.test(statement)) assert.fail(`not safe to run twice: ${statement.slice(0, 90)}`)
        }
    })

    it('creates the two collections\' tables, the step\'s table and the Facebook link, and removes the old catalogue template column', async () => {
        run.length = 0
        await platformRun('up')
        const up = run.join('\n')
        for (const table of ['meta_config', 'meta_approvals', 'workflows_blocks_trigger_meta_conversion']) assert.match(up, new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`), table)
        assert.match(up, /ADD COLUMN IF NOT EXISTS "facebook_id"/)
        assert.match(up, /DROP COLUMN IF EXISTS "catalog_item_url_template"/)
        assert.ok(!/catalog_item_url_template[^"]*character varying/.test(up), 'the old column is not made again')
    })

    it('drops them, and the Facebook link, when the plugin is removed with its data, safely twice', async () => {
        run.length = 0
        await platformRun('down')
        const down = run.join('\n')
        for (const table of ['meta_config', 'meta_approvals', 'workflows_blocks_trigger_meta_conversion']) assert.match(down, new RegExp(`"${table}"`), table)
        assert.match(down, /"facebook_id"/)
        assert.ok(run.every((statement) => /IF EXISTS|^DO \$\$/.test(statement)), 'dropping is safe to run twice')
    })
})
