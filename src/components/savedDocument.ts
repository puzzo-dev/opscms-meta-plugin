'use client'

import { useCallback, useRef } from 'react'
import { useDocumentInfo, useForm, useLocale, useServerFunctions } from '@payloadcms/ui'
import type { FormState } from 'payload'
import { deepCopyObjectSimpleWithoutReactComponents } from 'payload/shared'

import { fieldsChangedOnServer } from './fieldsChangedOnServer'
import { readJson } from './shared'

/** This site's Meta settings as saved (null when they could not be read). */
export function readSavedConfig(id: number | string): Promise<unknown> {
    return fetch(`/api/meta-config/${encodeURIComponent(String(id))}?depth=0`)
        .then(readJson)
        .catch(() => null)
}

/**
 * Shows in the open form what a step of the Meta panel saved on the server, as a reload would, without one.
 *
 * The steps save through this plugin's endpoints, not through the form. Payload asks the server for the form again (which decides which fields are shown: the catalog's
 * link template once the catalog is on, the Pixel ID once the Pixel is on, the WhatsApp IDs once WhatsApp is on) only after the person changes something, so setting a
 * value from code left those fields hidden until the page was reloaded. Here the saved document is given to the form (the fields the server changed, and the document
 * Payload compares a save with, so "Last Modified" is right and Payload does not warn that someone else changed it), and the form is asked of the server again, as
 * Payload does after a change.
 */
export function useShowSavedDocument(): (saved: unknown) => Promise<void> {
    const { id, collectionSlug, docPermissions, getDocPreferences, updateSavedDocumentData } = useDocumentInfo()
    const { getFields, dispatchFields } = useForm()
    const { getFormState } = useServerFunctions()
    const { code: locale } = useLocale()
    const merged = useRef<FormState>({})

    return useCallback(
        async (saved: unknown) => {
            if (!saved || typeof saved !== 'object' || !('id' in saved) || !(saved as { id?: unknown }).id) return
            const document = saved as Record<string, unknown>
            const current = getFields()
            const changed = fieldsChangedOnServer(current, document)
            updateSavedDocumentData(document)
            if (Object.keys(changed).length === 0 || !collectionSlug) return
            dispatchFields({ type: 'UPDATE_MANY', formState: changed })
            try {
                const result = await getFormState({
                    id,
                    collectionSlug,
                    docPermissions,
                    docPreferences: await getDocPreferences(),
                    formState: deepCopyObjectSimpleWithoutReactComponents({ ...current, ...changed }),
                    locale,
                    operation: 'update',
                    renderAllFields: false,
                    schemaPath: collectionSlug,
                    skipValidation: true,
                })
                if (result && 'state' in result && result.state) dispatchFields({ type: 'MERGE_SERVER_STATE', prevStateRef: merged, serverState: result.state })
            } catch {
                // The values are in the form; a field they switch on shows at the next change or reload.
            }
        },
        [id, collectionSlug, docPermissions, getDocPreferences, updateSavedDocumentData, getFields, dispatchFields, getFormState, locale],
    )
}
