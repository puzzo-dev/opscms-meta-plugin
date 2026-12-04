'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { useDocumentInfo, useForm } from '@payloadcms/ui'
import {
    FieldWrapper, LoadingState, EmptyState, ErrorState, SuccessState, ConnectButton,
    useMetaAppInfo, openMetaOAuthPopup, readJson,
} from '../shared'

interface ExtensionSnapshot {
    fbeExternalBusinessId?: string | null
    pixelId?: string | null
    pixelEnabled?: boolean
    businessManagerId?: string | null
}

const hintStyle: React.CSSProperties = { fontSize: '0.8125rem', lineHeight: 1.45, margin: '0 0 0.5rem' }
const rowStyle: React.CSSProperties = { display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.5rem' }

/**
 * "Set up with Meta": Meta Business Extension. Meta's own window creates or picks the business and its Pixel and takes the
 * owner through Meta's terms; the Pixel then fills in here. Works with or without the Facebook login on the Connection tab.
 */
export const MetaBusinessExtensionPanel: React.FC = () => {
    const { id } = useDocumentInfo()
    const { dispatchFields } = useForm()
    const appInfo = useMetaAppInfo()
    const [doc, setDoc] = useState<ExtensionSnapshot | null>(null)
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const loadDoc = useCallback((): Promise<ExtensionSnapshot | null> => {
        if (!id) return Promise.resolve(null)
        setLoading(true)
        return fetch(`/api/meta-config/${id}?depth=0`)
            .then(readJson)
            .then((data: ExtensionSnapshot) => { setDoc(data); return data })
            .catch(() => null)
            .finally(() => setLoading(false))
    }, [id])

    useEffect(() => { void loadDoc() }, [loadDoc])

    /** Puts what the server saved into the open form, so a later Save does not write the old values back. */
    const syncForm = (values: ExtensionSnapshot) => {
        dispatchFields({ type: 'UPDATE', path: 'fbeExternalBusinessId', value: values.fbeExternalBusinessId ?? '' })
        dispatchFields({ type: 'UPDATE', path: 'pixelId', value: values.pixelId ?? '' })
        dispatchFields({ type: 'UPDATE', path: 'pixelEnabled', value: Boolean(values.pixelEnabled) })
        if (values.businessManagerId) dispatchFields({ type: 'UPDATE', path: 'businessManagerId', value: values.businessManagerId })
    }

    const start = () => {
        if (!id) return
        setError(null)
        setNotice(null)
        openMetaOAuthPopup(`/api/meta-fbe/start?configId=${id}&popup=1`, (result) => {
            if (result.error) setError(result.error)
            void loadDoc().then((fresh) => {
                if (!fresh) return
                syncForm(fresh)
                if (fresh.fbeExternalBusinessId && fresh.pixelId && !result.error) setNotice(`Meta set up Pixel ${fresh.pixelId}. The site loads it for visitors who allow marketing cookies.`)
            })
        })
    }

    const manage = () => {
        if (!id) return
        window.open(`/api/meta-fbe/manage?configId=${id}`, 'payload-meta-fbe-manage', 'popup=yes,width=900,height=760')
    }

    const remove = () => {
        if (!id) return
        setBusy(true)
        setError(null)
        setNotice(null)
        fetch('/api/meta-fbe/uninstall', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ configId: id }),
        })
            .then(readJson)
            .then((data: { error?: string; warning?: string | null }) => {
                if (data.error) { setError(data.error); return }
                syncForm({ fbeExternalBusinessId: null, pixelId: null, pixelEnabled: false })
                setNotice(data.warning || 'Removed. Meta no longer sends this site\'s Pixel through the Business Extension.')
                void loadDoc()
            })
            .catch(() => setError('Failed to remove the Business Extension'))
            .finally(() => setBusy(false))
    }

    if (!id) {
        return (
            <FieldWrapper path="metaBusinessExtensionPanel" label="Set up with Meta">
                <EmptyState message="Save the document first, then Set up with Meta will be available." />
            </FieldWrapper>
        )
    }

    const installed = Boolean(doc?.fbeExternalBusinessId)

    return (
        <FieldWrapper path="metaBusinessExtensionPanel" label="Set up with Meta">
            {error && <ErrorState message={error} />}
            {notice && <SuccessState message={notice} />}
            {loading && !doc ? (
                <LoadingState message="Loading…" />
            ) : installed ? (
                <>
                    <SuccessState message={doc?.pixelId ? `Set up with Meta. Pixel ${doc.pixelId}.` : 'Set up with Meta.'} />
                    <p style={hintStyle}>Change the business, Pixel or ad account in Meta&apos;s own window. Remove takes this site&apos;s connection off Meta and clears the Pixel here.</p>
                    <div style={rowStyle}>
                        <ConnectButton onClick={manage} disabled={busy}>Manage in Meta</ConnectButton>
                        <ConnectButton onClick={remove} disabled={busy}>{busy ? 'Removing…' : 'Remove'}</ConnectButton>
                    </div>
                </>
            ) : (
                <>
                    <p style={hintStyle}>
                        Meta opens its own window. There you choose or create the business and its Pixel, and accept Meta&apos;s terms.
                        The Pixel then fills in here, and the site loads it.
                    </p>
                    <ConnectButton onClick={start} disabled={!appInfo.configured || busy}>Set up with Meta</ConnectButton>
                </>
            )}
        </FieldWrapper>
    )
}
