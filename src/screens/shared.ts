import { VOCABULARY_VERSION, hostErrors } from 'opscms-sdk'
import type { ActionFn, Block, ScreenContext, ScreenDocument } from 'opscms-sdk'

import { authorizedConfig, type Config, type Failure } from '../connect/service'

export type Context = Parameters<ActionFn>[0]
export type Result = Awaited<ReturnType<ActionFn>>

export const ROLES: Array<'super-admin' | 'admin' | 'editor'> = ['super-admin', 'admin', 'editor']

export const drawn = (blocks: Block[], extra: Partial<ScreenDocument> = {}): ScreenDocument => ({ vocabulary: VOCABULARY_VERSION, blocks, ...extra })

/** A failure as the platform shows it: a sentence, with the status Meta's or the plugin's answer had. */
export const refuse = (failure: Pick<Failure, 'error' | 'status'>) => hostErrors().api(failure.error, failure.status >= 400 && failure.status < 600 ? failure.status : 409, undefined, true)

/** The connection the screen sits in, with its tokens readable on the server, or null for a form that is not saved yet. A person with no right to it is refused. */
export async function configOf(context: ScreenContext): Promise<Config | null> {
    const { document, req } = context
    if (document?.collection !== 'meta-config' || document.id === undefined) return null
    const found = await authorizedConfig(req, document.id)
    if (!found.ok) throw refuse(found)
    return found.config
}

/** The same, for an action: a form that is not saved yet is a sentence, not an empty screen. */
export async function configForAction(context: Context): Promise<Config> {
    const config = await configOf(context)
    if (!config) throw hostErrors().api('Save the document first.', 400, undefined, true)
    return config
}

/** The text a person typed into a box of the screen, or ''. */
export const typed = (input: Record<string, unknown>, name: string): string => (typeof input[name] === 'string' ? (input[name] as string).trim() : '')

/** The fields of the connection that the open form shows, as they are now saved: the form is given these after an action changed them. Never a token. */
const SHOWN = [
    'authMethod', 'connectionStatus', 'facebookPageId', 'facebookPageName', 'instagramBusinessAccountId', 'instagramUsername', 'businessManagerId',
    'catalogEnabled', 'catalogId', 'catalogSourceCollection', 'pixelEnabled', 'pixelId', 'fbeExternalBusinessId', 'whatsappEnabled', 'whatsappPhoneNumberId',
    'whatsappBusinessAccountId', 'threadsEnabled', 'threadsUserId', 'threadsUsername',
] as const

export async function savedFields(context: ScreenContext): Promise<Record<string, unknown>> {
    const config = await configOf(context)
    return Object.fromEntries(SHOWN.map((name) => [name, config?.[name] ?? null]))
}

export const optionsOf = <T>(items: T[], value: (item: T) => string, label: (item: T) => string) => items.map((item) => ({ value: value(item), label: label(item) }))
