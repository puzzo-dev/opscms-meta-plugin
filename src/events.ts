import type { Config } from 'payload'

/** The names of what the plugin reports about a site's WhatsApp templates. A workflow stores the name, so one is never renamed. */
export const EVENTS = {
    NEEDS_ATTENTION: 'meta.template.needs_attention',
    STATUS_CHANGED: 'meta.template.status_changed',
    CATEGORY_CHANGED: 'meta.template.category_changed',
    QUALITY_CHANGED: 'meta.template.quality_changed',
    COMPONENTS_CHANGED: 'meta.template.components_changed',
} as const

/** Every event the plugin raises, as the platform offers it to workflows. */
export const metaEvents = [
    { name: EVENTS.NEEDS_ATTENTION, label: 'WhatsApp Message Needs Attention (Meta did not approve it)', meaning: 'A WhatsApp message was not approved, so the owner must act.' },
    { name: EVENTS.STATUS_CHANGED, label: 'WhatsApp Template Approval Changed', meaning: 'Meta approved, rejected, paused or disabled a WhatsApp message.' },
    { name: EVENTS.CATEGORY_CHANGED, label: 'WhatsApp Template Category Changed', meaning: 'Meta changed a WhatsApp message\'s category.' },
    { name: EVENTS.QUALITY_CHANGED, label: 'WhatsApp Template Quality Changed', meaning: 'Meta changed a WhatsApp message\'s quality rating.' },
    { name: EVENTS.COMPONENTS_CHANGED, label: 'WhatsApp Template Components Changed', meaning: 'Meta changed the parts of a WhatsApp message.' },
]

/**
 * The config's `custom` with the plugin's events in the platform's list (`workflowEvents`). An entry already there for one of them is replaced.
 * A platform that keeps no such list ignores it.
 */
export function customWithEvents(custom: Config['custom']): NonNullable<Config['custom']> {
    const listed = (custom?.workflowEvents ?? []) as Array<{ name: string }>
    const declared = metaEvents.map((event) => ({ ...event, raisedBy: 'meta-ads' }))
    return {
        ...custom,
        workflowEvents: [...listed.filter((entry) => !declared.some((event) => event.name === entry.name)), ...declared],
    }
}
