import { sqlMigration } from 'opscms-sdk'

/**
 * The plugin's tables (the connection to Meta, the approvals of message templates), the table of the workflow step it adds, their enum types, their columns on the
 * platform's shared table of locked documents, and the Facebook sign-in link on a person's account. Made from the platform's own schema, so table, index and type
 * names are exactly what the configuration expects. Safe to run on a database that already has the change: the platform made these tables before the plugin was
 * installed from npm. It also removes the old catalogue address template, which nothing reads any more.
 *
 * Removing the plugin with its data drops them, and every saved Meta step of a workflow with them.
 */
export const migration = sqlMigration('meta-ads:20261212_120000_create_tables', {
  up: [
    "DO $$ BEGIN CREATE TYPE \"public\".\"enum_meta_approvals_status\" AS ENUM('pending', 'approved', 'rejected', 'paused', 'disabled', 'invalid', 'failed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "DO $$ BEGIN CREATE TYPE \"public\".\"enum_meta_config_auth_method\" AS ENUM('manual', 'oauth'); EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "DO $$ BEGIN CREATE TYPE \"public\".\"enum_meta_config_connection_status\" AS ENUM('connected', 'disconnected', 'untested'); EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "DO $$ BEGIN CREATE TYPE \"public\".\"enum_workflows_blocks_trigger_meta_conversion_event_name\" AS ENUM('Lead', 'Purchase', 'AddToCart', 'InitiateCheckout', 'ViewContent', 'CompleteRegistration'); EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "CREATE SEQUENCE IF NOT EXISTS public.meta_approvals_id_seq\n    AS integer\n    START WITH 1\n    INCREMENT BY 1\n    NO MINVALUE\n    NO MAXVALUE\n    CACHE 1",
    "CREATE SEQUENCE IF NOT EXISTS public.meta_config_id_seq\n    AS integer\n    START WITH 1\n    INCREMENT BY 1\n    NO MINVALUE\n    NO MAXVALUE\n    CACHE 1",
    "CREATE TABLE IF NOT EXISTS \"meta_approvals\" (\n    id integer NOT NULL,\n    site_id integer NOT NULL,\n    template_key character varying NOT NULL,\n    content_hash character varying NOT NULL,\n    meta_name character varying NOT NULL,\n    language character varying NOT NULL,\n    category character varying,\n    status public.enum_meta_approvals_status DEFAULT 'pending'::public.enum_meta_approvals_status NOT NULL,\n    meta_template_id character varying,\n    waba_id character varying,\n    rejection_reason character varying,\n    body character varying,\n    parameters jsonb,\n    alerted_status character varying,\n    updated_at timestamp(3) with time zone DEFAULT now() NOT NULL,\n    created_at timestamp(3) with time zone DEFAULT now() NOT NULL\n)",
    "CREATE TABLE IF NOT EXISTS \"meta_config\" (\n    id integer NOT NULL,\n    label character varying NOT NULL,\n    site_id integer NOT NULL,\n    is_active boolean DEFAULT true,\n    organization_id integer NOT NULL,\n    access_token character varying,\n    business_manager_id character varying,\n    connection_status public.enum_meta_config_connection_status DEFAULT 'untested'::public.enum_meta_config_connection_status,\n    auth_method public.enum_meta_config_auth_method DEFAULT 'manual'::public.enum_meta_config_auth_method,\n    oauth_user_access_token character varying,\n    oauth_expires_at timestamp(3) with time zone,\n    facebook_page_id character varying,\n    facebook_page_name character varying,\n    instagram_business_account_id character varying,\n    instagram_username character varying,\n    pixel_enabled boolean DEFAULT false,\n    pixel_id character varying,\n    catalog_enabled boolean DEFAULT false,\n    catalog_id character varying,\n    catalog_source_collection character varying,\n    whatsapp_enabled boolean DEFAULT false,\n    whatsapp_phone_number_id character varying,\n    whatsapp_business_account_id character varying,\n    threads_enabled boolean DEFAULT false,\n    threads_user_id character varying,\n    threads_username character varying,\n    threads_access_token character varying,\n    threads_token_expires_at timestamp(3) with time zone,\n    updated_at timestamp(3) with time zone DEFAULT now() NOT NULL,\n    created_at timestamp(3) with time zone DEFAULT now() NOT NULL,\n    fbe_external_business_id character varying,\n    capi_access_token character varying\n)",
    "CREATE TABLE IF NOT EXISTS \"workflows_blocks_trigger_meta_conversion\" (\n    _order integer NOT NULL,\n    _parent_id integer NOT NULL,\n    _path text NOT NULL,\n    id character varying NOT NULL,\n    event_name public.enum_workflows_blocks_trigger_meta_conversion_event_name NOT NULL,\n    value character varying,\n    currency character varying,\n    content_name character varying,\n    event_source_url character varying,\n    email character varying,\n    phone character varying,\n    block_name character varying\n)",
    "ALTER SEQUENCE public.meta_approvals_id_seq OWNED BY public.meta_approvals.id",
    "ALTER SEQUENCE public.meta_config_id_seq OWNED BY public.meta_config.id",
    "ALTER TABLE ONLY public.meta_approvals ALTER COLUMN id SET DEFAULT nextval('public.meta_approvals_id_seq'::regclass)",
    "ALTER TABLE ONLY public.meta_config ALTER COLUMN id SET DEFAULT nextval('public.meta_config_id_seq'::regclass)",
    "DO $$ BEGIN ALTER TABLE ONLY public.meta_approvals\n    ADD CONSTRAINT meta_approvals_pkey PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.meta_config\n    ADD CONSTRAINT meta_config_pkey PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.workflows_blocks_trigger_meta_conversion\n    ADD CONSTRAINT workflows_blocks_trigger_meta_conversion_pkey PRIMARY KEY (id); EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.meta_approvals\n    ADD CONSTRAINT meta_approvals_site_id_sites_id_fk FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.meta_config\n    ADD CONSTRAINT meta_config_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.meta_config\n    ADD CONSTRAINT meta_config_site_id_sites_id_fk FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE SET NULL; EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE ONLY public.workflows_blocks_trigger_meta_conversion\n    ADD CONSTRAINT workflows_blocks_trigger_meta_conversion_parent_id_fk FOREIGN KEY (_parent_id) REFERENCES public.workflows(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object OR duplicate_table OR invalid_table_definition THEN NULL; END $$",
    "CREATE INDEX IF NOT EXISTS meta_approvals_created_at_idx ON public.meta_approvals USING btree (created_at)",
    "CREATE INDEX IF NOT EXISTS meta_approvals_meta_template_id_idx ON public.meta_approvals USING btree (meta_template_id)",
    "CREATE INDEX IF NOT EXISTS meta_approvals_site_idx ON public.meta_approvals USING btree (site_id)",
    "CREATE INDEX IF NOT EXISTS meta_approvals_status_idx ON public.meta_approvals USING btree (status)",
    "CREATE INDEX IF NOT EXISTS meta_approvals_template_key_idx ON public.meta_approvals USING btree (template_key)",
    "CREATE INDEX IF NOT EXISTS meta_approvals_updated_at_idx ON public.meta_approvals USING btree (updated_at)",
    "CREATE INDEX IF NOT EXISTS meta_config_created_at_idx ON public.meta_config USING btree (created_at)",
    "CREATE INDEX IF NOT EXISTS meta_config_organization_idx ON public.meta_config USING btree (organization_id)",
    "CREATE INDEX IF NOT EXISTS meta_config_site_idx ON public.meta_config USING btree (site_id)",
    "CREATE INDEX IF NOT EXISTS meta_config_updated_at_idx ON public.meta_config USING btree (updated_at)",
    "CREATE UNIQUE INDEX IF NOT EXISTS \"site_templateKey_contentHash_idx\" ON public.meta_approvals USING btree (site_id, template_key, content_hash)",
    "CREATE INDEX IF NOT EXISTS workflows_blocks_trigger_meta_conversion_order_idx ON public.workflows_blocks_trigger_meta_conversion USING btree (_order)",
    "CREATE INDEX IF NOT EXISTS workflows_blocks_trigger_meta_conversion_parent_id_idx ON public.workflows_blocks_trigger_meta_conversion USING btree (_parent_id)",
    "CREATE INDEX IF NOT EXISTS workflows_blocks_trigger_meta_conversion_path_idx ON public.workflows_blocks_trigger_meta_conversion USING btree (_path)",
    "ALTER TABLE \"users\" ADD COLUMN IF NOT EXISTS \"facebook_id\" character varying",
    "CREATE UNIQUE INDEX IF NOT EXISTS \"users_facebook_id_idx\" ON \"users\" USING btree (\"facebook_id\")",
    "ALTER TABLE IF EXISTS \"meta_config\" DROP COLUMN IF EXISTS \"catalog_item_url_template\"",
    "ALTER TABLE \"payload_locked_documents_rels\" ADD COLUMN IF NOT EXISTS \"meta_config_id\" integer",
    "ALTER TABLE \"payload_locked_documents_rels\" ADD COLUMN IF NOT EXISTS \"meta_approvals_id\" integer",
    "DO $$ BEGIN ALTER TABLE \"payload_locked_documents_rels\" ADD CONSTRAINT \"payload_locked_documents_rels_meta_config_fk\" FOREIGN KEY (meta_config_id) REFERENCES meta_config(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "DO $$ BEGIN ALTER TABLE \"payload_locked_documents_rels\" ADD CONSTRAINT \"payload_locked_documents_rels_meta_approvals_fk\" FOREIGN KEY (meta_approvals_id) REFERENCES meta_approvals(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$",
    "CREATE INDEX IF NOT EXISTS payload_locked_documents_rels_meta_approvals_id_idx ON public.payload_locked_documents_rels USING btree (meta_approvals_id)",
  ],
  down: [
    "DROP INDEX IF EXISTS \"users_facebook_id_idx\"",
    "ALTER TABLE \"users\" DROP COLUMN IF EXISTS \"facebook_id\"",
    "ALTER TABLE \"payload_locked_documents_rels\" DROP COLUMN IF EXISTS \"meta_config_id\"",
    "ALTER TABLE \"payload_locked_documents_rels\" DROP COLUMN IF EXISTS \"meta_approvals_id\"",
    "DROP TABLE IF EXISTS \"workflows_blocks_trigger_meta_conversion\" CASCADE",
    "DROP TABLE IF EXISTS \"meta_approvals\" CASCADE",
    "DROP TABLE IF EXISTS \"meta_config\" CASCADE",
    "DROP TYPE IF EXISTS \"public\".\"enum_meta_approvals_status\"",
    "DROP TYPE IF EXISTS \"public\".\"enum_meta_config_auth_method\"",
    "DROP TYPE IF EXISTS \"public\".\"enum_meta_config_connection_status\"",
    "DROP TYPE IF EXISTS \"public\".\"enum_workflows_blocks_trigger_meta_conversion_event_name\"",
  ],
})
