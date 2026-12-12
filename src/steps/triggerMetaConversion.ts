import type { WorkflowStepDefinition } from 'opscms-sdk'
import type { Field } from 'payload'

import { metaConversionEventHandler } from '../actions/metaActions'

/**
 * The workflow step "Trigger Meta Conversion Event": one server-side event to the site's Meta Conversions API. The block's slug and its fields are the ones sites
 * have saved, so the workflows already built keep running.
 */
const fields: Field[] = [
    {
        name: 'event_name',
        type: 'select',
        required: true,
        options: [
            { label: 'Lead', value: 'Lead' },
            { label: 'Purchase', value: 'Purchase' },
            { label: 'AddToCart', value: 'AddToCart' },
            { label: 'InitiateCheckout', value: 'InitiateCheckout' },
            { label: 'ViewContent', value: 'ViewContent' },
            { label: 'CompleteRegistration', value: 'CompleteRegistration' },
        ],
        admin: { description: 'Meta standard event name.' },
    },
    { name: 'value', type: 'text', admin: { description: 'Numeric value, e.g. order total. Supports {{var}} (e.g. {{order_total}}).', custom: { widget: { widget: 'workflow-variable' } } } },
    {
        name: 'currency',
        type: 'text',
        admin: { description: 'Leave empty: the value is sent in the order\'s currency, else the shop\'s. Type a 3-letter code only for a value in another currency.' },
    },
    { name: 'content_name', type: 'text', admin: { description: 'Optional. Supports {{var}}.', custom: { widget: { widget: 'workflow-variable' } } } },
    { name: 'event_source_url', type: 'text', admin: { description: 'Optional. Supports {{var}}.', custom: { widget: { widget: 'workflow-variable' } } } },
    {
        type: 'row',
        fields: [
            {
                name: 'email',
                type: 'text',
                admin: { description: 'Optional, e.g. {{doc.email}}. SHA-256 hashed before sending — improves Meta\'s event match quality, raw value never leaves the server.', width: '50%', custom: { widget: { widget: 'workflow-variable' } } },
            },
            {
                name: 'phone',
                type: 'text',
                admin: { description: 'Optional, e.g. {{doc.phone}}. SHA-256 hashed before sending.', width: '50%', custom: { widget: { widget: 'workflow-variable' } } },
            },
        ],
    },
]

export const triggerMetaConversionStep: WorkflowStepDefinition = {
    blockType: 'trigger_meta_conversion',
    label: 'Trigger Meta Conversion Event',
    fields,
    handler: (context) => metaConversionEventHandler(context),
}
