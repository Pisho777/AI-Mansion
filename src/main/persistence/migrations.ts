/**
 * Versioned SQLite Schema Migrations — AI MANSION
 * Runs additive, transactional migrations without recreating or wiping existing databases.
 */

import type Database from 'better-sqlite3';

export interface SchemaMigrationRecord {
  version: number;
  name: string;
  appliedAt: number;
}

interface MigrationDefinition {
  version: number;
  name: string;
  sql: string;
  /**
   * Table rebuilds (SQLite cannot drop a UNIQUE constraint in place) must run with foreign keys
   * off, or dropping the old table would fire ON DELETE SET NULL on every referencing row.
   * The runner turns them off outside the transaction and checks integrity before committing.
   */
  rebuildsTables?: boolean;
}

const MIGRATIONS: MigrationDefinition[] = [
  {
    version: 1,
    name: 'v1_core_tables',
    sql: `
      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        assignee TEXT,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        model_id TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        external_session_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_message_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_character_updated
        ON sessions(character_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata_json TEXT,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_conversations_char_ts
        ON conversations(character_id, timestamp);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        trace_id TEXT,
        component TEXT NOT NULL,
        action TEXT NOT NULL,
        agent_id TEXT,
        payload_json TEXT,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_logs_ts
        ON audit_logs(timestamp DESC);

      CREATE TABLE IF NOT EXISTS orchestration_executions (
        execution_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        session_id TEXT,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_exec_task
        ON orchestration_executions(task_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS orchestration_messages (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        execution_id TEXT NOT NULL,
        from_agent_id TEXT NOT NULL,
        to_agent_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_msg_task
        ON orchestration_messages(task_id, timestamp ASC);

      CREATE TABLE IF NOT EXISTS orchestration_validations (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        execution_id TEXT,
        command_id TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orch_val_task
        ON orchestration_validations(task_id, started_at DESC);
    `,
  },
  {
    version: 2,
    name: 'v2_organizational_system',
    sql: `
      CREATE TABLE IF NOT EXISTS departments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        manager_profile_id TEXT,
        workflow_ids_json TEXT NOT NULL DEFAULT '[]',
        settings_json TEXT NOT NULL DEFAULT '{}',
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_departments_active
        ON departments(active, name);

      CREATE TABLE IF NOT EXISTS organizational_roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        superior_role_id TEXT REFERENCES organizational_roles(id) ON DELETE SET NULL,
        is_supervisor_role INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_org_roles_dept
        ON organizational_roles(department_id, active);

      CREATE TABLE IF NOT EXISTS organizational_agents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        role_id TEXT REFERENCES organizational_roles(id) ON DELETE SET NULL,
        provider_adapter_id TEXT NOT NULL,
        external_agent_id TEXT,
        model_id TEXT,
        supervisor_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
        workstation_id TEXT,
        availability TEXT NOT NULL DEFAULT 'available',
        data_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_org_agents_dept_role
        ON organizational_agents(department_id, role_id, active);
      CREATE INDEX IF NOT EXISTS idx_org_agents_provider
        ON organizational_agents(provider_adapter_id, availability);

      CREATE TABLE IF NOT EXISTS prompt_versions (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        target_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '',
        author TEXT NOT NULL DEFAULT 'master',
        restored_from_version_id TEXT,
        content_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(scope, target_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_prompt_versions_lookup
        ON prompt_versions(scope, target_id, version DESC);

      CREATE TABLE IF NOT EXISTS workflow_definitions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        default_supervisor_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        is_template INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        current_version INTEGER NOT NULL DEFAULT 1,
        max_revisions INTEGER NOT NULL DEFAULT 2,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_workflow_defs_dept_active
        ON workflow_definitions(department_id, active, is_template);

      CREATE TABLE IF NOT EXISTS workflow_versions (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        changelog TEXT NOT NULL DEFAULT '',
        steps_json TEXT NOT NULL,
        created_by TEXT NOT NULL DEFAULT 'master',
        created_at INTEGER NOT NULL,
        UNIQUE(workflow_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_workflow_versions_wf
        ON workflow_versions(workflow_id, version DESC);

      CREATE TABLE IF NOT EXISTS workflow_steps (
        id TEXT PRIMARY KEY,
        workflow_version_id TEXT NOT NULL REFERENCES workflow_versions(id) ON DELETE CASCADE,
        step_key TEXT NOT NULL,
        order_index INTEGER NOT NULL,
        step_type TEXT NOT NULL,
        assignee_type TEXT NOT NULL,
        assignee_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        role_id TEXT REFERENCES organizational_roles(id) ON DELETE SET NULL,
        supervisor_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        data_json TEXT NOT NULL,
        UNIQUE(workflow_version_id, step_key)
      );
      CREATE INDEX IF NOT EXISTS idx_workflow_steps_role
        ON workflow_steps(role_id);

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        objective TEXT NOT NULL,
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        supervisor_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        workflow_id TEXT REFERENCES workflow_definitions(id) ON DELETE SET NULL,
        workflow_version INTEGER,
        workspace_root TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_projects_status_dept
        ON projects(status, department_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS project_members (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        agent_profile_id TEXT NOT NULL REFERENCES organizational_agents(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL,
        PRIMARY KEY(project_id, agent_profile_id)
      );

      CREATE TABLE IF NOT EXISTS task_handoffs (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        workflow_id TEXT REFERENCES workflow_definitions(id) ON DELETE SET NULL,
        workflow_version INTEGER,
        workflow_run_id TEXT,
        from_task_id TEXT NOT NULL,
        to_task_id TEXT NOT NULL,
        from_execution_id TEXT,
        deliverable_version_id TEXT,
        from_agent_profile_id TEXT,
        to_agent_profile_id TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_task_handoffs_to_from
        ON task_handoffs(to_task_id, from_task_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_task_handoffs_run
        ON task_handoffs(workflow_run_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS deliverable_versions (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        task_id TEXT NOT NULL,
        execution_id TEXT,
        workflow_run_id TEXT,
        agent_profile_id TEXT,
        adapter_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(task_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_deliverables_task_ver
        ON deliverable_versions(task_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_deliverables_proj
        ON deliverable_versions(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS review_decisions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        deliverable_version_id TEXT,
        execution_id TEXT,
        workflow_run_id TEXT,
        decision TEXT NOT NULL,
        reviewer_type TEXT NOT NULL,
        reviewer_profile_id TEXT,
        attempt INTEGER NOT NULL DEFAULT 1,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_review_decisions_task
        ON review_decisions(task_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_review_decisions_status
        ON review_decisions(decision, created_at DESC);

      CREATE TABLE IF NOT EXISTS work_schedules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        workflow_id TEXT REFERENCES workflow_definitions(id) ON DELETE SET NULL,
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        supervisor_profile_id TEXT REFERENCES organizational_agents(id) ON DELETE SET NULL,
        active INTEGER NOT NULL DEFAULT 1,
        next_run_at INTEGER,
        last_run_at INTEGER,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_work_schedules_due
        ON work_schedules(active, next_run_at);

      CREATE TABLE IF NOT EXISTS schedule_executions (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL REFERENCES work_schedules(id) ON DELETE CASCADE,
        workflow_run_id TEXT,
        root_group_id TEXT,
        status TEXT NOT NULL,
        message TEXT,
        triggered_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_schedule_execs_sched
        ON schedule_executions(schedule_id, triggered_at DESC);
    `,
  },
  {
    version: 3,
    name: 'v3_central_store_usage_preferences',
    sql: `
      CREATE TABLE IF NOT EXISTS personality_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        data_json TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_personalities (
        id TEXT PRIMARY KEY,
        agent_profile_id TEXT,
        character_id TEXT,
        template_id TEXT,
        social_name TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_personalities_agent
        ON agent_personalities(agent_profile_id);
      CREATE INDEX IF NOT EXISTS idx_agent_personalities_char
        ON agent_personalities(character_id);

      -- Stores provider metadata & secret key references ONLY. Raw API keys NEVER touch SQLite.
      CREATE TABLE IF NOT EXISTS provider_configs (
        id TEXT PRIMARY KEY,
        adapter_id TEXT NOT NULL,
        provider_kind TEXT NOT NULL,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        base_url TEXT,
        binary_path TEXT,
        default_model TEXT NOT NULL DEFAULT '',
        settings_json TEXT NOT NULL DEFAULT '{}',
        secret_key_ref TEXT,
        last_tested_at INTEGER,
        last_test_ok INTEGER,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_provider_configs_adapter
        ON provider_configs(adapter_id, enabled);

      CREATE TABLE IF NOT EXISTS usage_records (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        execution_id TEXT,
        task_id TEXT,
        project_id TEXT,
        agent_profile_id TEXT,
        adapter_id TEXT NOT NULL,
        provider_config_id TEXT,
        model_id TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL,
        usage_source TEXT NOT NULL,
        is_local INTEGER NOT NULL DEFAULT 0,
        dedup_key TEXT UNIQUE,
        recorded_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_records_ts
        ON usage_records(recorded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_usage_records_agent
        ON usage_records(adapter_id, agent_profile_id, recorded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_usage_records_model
        ON usage_records(model_id, recorded_at DESC);

      CREATE TABLE IF NOT EXISTS usage_limits (
        id TEXT PRIMARY KEY,
        scope_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        daily_token_limit INTEGER,
        monthly_token_limit INTEGER,
        daily_request_limit INTEGER,
        monthly_budget_usd REAL,
        alert_threshold_pct REAL NOT NULL DEFAULT 80,
        on_limit_action TEXT NOT NULL DEFAULT 'notify',
        master_override_until INTEGER,
        active INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL,
        UNIQUE(scope_type, target_id)
      );

      CREATE TABLE IF NOT EXISTS provider_pricing (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        model_pattern TEXT NOT NULL,
        input_per_1m_usd REAL NOT NULL,
        output_per_1m_usd REAL NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(provider_id, model_pattern)
      );

      CREATE TABLE IF NOT EXISTS store_wallet (
        id TEXT PRIMARY KEY,
        balance_credits INTEGER NOT NULL DEFAULT 2500,
        lifetime_earned INTEGER NOT NULL DEFAULT 2500,
        lifetime_spent INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS store_inventory (
        item_id TEXT PRIMARY KEY,
        quantity INTEGER NOT NULL DEFAULT 0,
        installed_count INTEGER NOT NULL DEFAULT 0,
        acquired_at INTEGER NOT NULL,
        data_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS store_transactions (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price INTEGER NOT NULL,
        total_price INTEGER NOT NULL,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_store_tx_ts
        ON store_transactions(created_at DESC);

      CREATE TABLE IF NOT EXISTS app_preferences (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 4,
    name: 'v4_multiagent_diagnostics_and_roles',
    sql: `
      ALTER TABLE provider_configs ADD COLUMN version TEXT;
      ALTER TABLE provider_configs ADD COLUMN resolved_binary_path TEXT;
      ALTER TABLE provider_configs ADD COLUMN auth_status TEXT;
      ALTER TABLE provider_configs ADD COLUMN diagnostics_json TEXT;

      ALTER TABLE deliverable_versions ADD COLUMN status TEXT NOT NULL DEFAULT 'submitted';
      ALTER TABLE deliverable_versions ADD COLUMN superseded_by_version_id TEXT;
    `,
  },
  {
    version: 5,
    name: 'v5_release_permissions_memory_sessions',
    sql: `
      CREATE TABLE IF NOT EXISTS permission_profiles (
        agent_id TEXT PRIMARY KEY,
        profile_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS character_memories (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'character',
        source TEXT NOT NULL,
        source_ref TEXT,
        content TEXT NOT NULL,
        tags_json TEXT,
        visibility TEXT NOT NULL DEFAULT 'private',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_character_memories_char
        ON character_memories(character_id, scope, updated_at DESC);

      ALTER TABLE sessions ADD COLUMN resume_status TEXT;
      ALTER TABLE sessions ADD COLUMN resume_checked_at INTEGER;

      CREATE INDEX IF NOT EXISTS idx_audit_logs_action_ts
        ON audit_logs(action, timestamp DESC);
    `,
  },
  {
    version: 6,
    name: 'v6_character_controls',
    sql: `
      CREATE TABLE IF NOT EXISTS character_controls (
        character_id TEXT PRIMARY KEY,
        paused INTEGER NOT NULL DEFAULT 0,
        paused_at INTEGER,
        reason TEXT,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 7,
    name: 'v7_conversation_session_index',
    // Session lookups (message counts, history per session) scanned the whole table;
    // found by the release load test (latency grew with every 1000 turns).
    sql: `
      CREATE INDEX IF NOT EXISTS idx_conversations_session_ts
        ON conversations(session_id, timestamp);
    `,
  },
  {
    version: 8,
    name: 'v8_provider_accounts_models_quota',
    sql: `
      ALTER TABLE provider_configs ADD COLUMN account_label TEXT;
      ALTER TABLE provider_configs ADD COLUMN auth_method TEXT;

      CREATE TABLE IF NOT EXISTS provider_models (
        id TEXT NOT NULL,
        provider_config_id TEXT NOT NULL REFERENCES provider_configs(id) ON DELETE CASCADE,
        provider_kind TEXT NOT NULL,
        name TEXT NOT NULL,
        context_window INTEGER,
        capabilities_json TEXT NOT NULL DEFAULT '{}',
        available INTEGER NOT NULL DEFAULT 1,
        loaded INTEGER NOT NULL DEFAULT 0,
        quantization TEXT,
        source TEXT NOT NULL DEFAULT 'provider_api',
        discovered_at INTEGER NOT NULL,
        PRIMARY KEY(provider_config_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_provider_models_cfg
        ON provider_models(provider_config_id, available);

      CREATE TABLE IF NOT EXISTS provider_quota_snapshots (
        provider_config_id TEXT PRIMARY KEY REFERENCES provider_configs(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 9,
    name: 'v9_conversation_agent_binding',
    // ADR-012: a conversation records the operational agent and the account it runs on.
    sql: `
      ALTER TABLE sessions ADD COLUMN agent_profile_id TEXT;
      ALTER TABLE sessions ADD COLUMN provider_config_id TEXT;
      CREATE INDEX IF NOT EXISTS idx_sessions_agent_profile
        ON sessions(agent_profile_id, updated_at DESC);
    `,
  },
  {
    version: 10,
    name: 'v10_video_farm_channels',
    // ADR-013: the channel is the isolation boundary of the Video Production Farm.
    // Additive only: existing rows keep channel_id NULL (global resources, previous behaviour).
    sql: `
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        workspace_root TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS channel_accounts (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        provider_config_id TEXT NOT NULL REFERENCES provider_configs(id) ON DELETE CASCADE,
        granted_at INTEGER NOT NULL,
        PRIMARY KEY(channel_id, provider_config_id)
      );

      CREATE TABLE IF NOT EXISTS channel_tool_grants (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        tool_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        config_json TEXT NOT NULL DEFAULT '{}',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(channel_id, tool_id)
      );

      CREATE TABLE IF NOT EXISTS channel_knowledge (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        source_ref TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL DEFAULT 'master',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_channel_knowledge_channel
        ON channel_knowledge(channel_id, pinned, updated_at DESC);

      ALTER TABLE organizational_agents ADD COLUMN channel_id TEXT;
      ALTER TABLE workflow_definitions ADD COLUMN channel_id TEXT;
      ALTER TABLE projects ADD COLUMN channel_id TEXT;
      ALTER TABLE tasks ADD COLUMN channel_id TEXT;
      ALTER TABLE sessions ADD COLUMN channel_id TEXT;
      ALTER TABLE deliverable_versions ADD COLUMN channel_id TEXT;
      ALTER TABLE task_handoffs ADD COLUMN channel_id TEXT;
      ALTER TABLE review_decisions ADD COLUMN channel_id TEXT;
      ALTER TABLE audit_logs ADD COLUMN channel_id TEXT;

      CREATE INDEX IF NOT EXISTS idx_org_agents_channel ON organizational_agents(channel_id, active);
      CREATE INDEX IF NOT EXISTS idx_workflow_defs_channel ON workflow_definitions(channel_id);
      CREATE INDEX IF NOT EXISTS idx_projects_channel ON projects(channel_id, status);
      CREATE INDEX IF NOT EXISTS idx_tasks_channel ON tasks(channel_id, status);
      CREATE INDEX IF NOT EXISTS idx_sessions_channel ON sessions(channel_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_deliverables_channel ON deliverable_versions(channel_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_channel ON audit_logs(channel_id, timestamp DESC);
    `,
  },
  {
    version: 11,
    name: 'v11_blueprint_organization',
    // Blueprint Visual Organization (docs/Reports/blueprint/blueprint-architecture-report.md).
    // Departments and roles become organization-scoped (channel_id) and their names unique per
    // organization instead of across the whole app. Every row is copied 1:1; ids never change.
    rebuildsTables: true,
    sql: `
      CREATE TABLE departments_v11 (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        manager_profile_id TEXT,
        workflow_ids_json TEXT NOT NULL DEFAULT '[]',
        settings_json TEXT NOT NULL DEFAULT '{}',
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO departments_v11 (
        id, channel_id, name, description, manager_profile_id, workflow_ids_json, settings_json,
        active, created_at, updated_at
      )
      SELECT id, NULL, name, description, manager_profile_id, workflow_ids_json, settings_json,
        active, created_at, updated_at
      FROM departments;
      DROP TABLE departments;
      ALTER TABLE departments_v11 RENAME TO departments;
      CREATE INDEX IF NOT EXISTS idx_departments_active ON departments(active, name);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_scope_name
        ON departments(COALESCE(channel_id, ''), lower(name));

      CREATE TABLE organizational_roles_v11 (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        superior_role_id TEXT REFERENCES organizational_roles(id) ON DELETE SET NULL,
        is_supervisor_role INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO organizational_roles_v11 (
        id, channel_id, name, description, department_id, superior_role_id, is_supervisor_role,
        data_json, active, created_at, updated_at
      )
      SELECT id, NULL, name, description, department_id, superior_role_id, is_supervisor_role,
        data_json, active, created_at, updated_at
      FROM organizational_roles;
      DROP TABLE organizational_roles;
      ALTER TABLE organizational_roles_v11 RENAME TO organizational_roles;
      CREATE INDEX IF NOT EXISTS idx_org_roles_dept ON organizational_roles(department_id, active);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_org_roles_scope_name
        ON organizational_roles(COALESCE(channel_id, ''), lower(name));
      CREATE INDEX IF NOT EXISTS idx_departments_channel ON departments(channel_id, active);
      CREATE INDEX IF NOT EXISTS idx_org_roles_channel ON organizational_roles(channel_id, active);

      -- Visual-only state of the editor. A node's position never affects identity or execution.
      CREATE TABLE IF NOT EXISTS blueprint_layouts (
        scope_id TEXT NOT NULL,
        node_key TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        width REAL,
        height REAL,
        collapsed INTEGER NOT NULL DEFAULT 0,
        group_key TEXT,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(scope_id, node_key)
      );

      -- Structure snapshots per organization (scope 'global' = Organização principal).
      CREATE TABLE IF NOT EXISTS organization_versions (
        id TEXT PRIMARY KEY,
        scope_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        author_type TEXT NOT NULL,
        author_id TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL,
        restored_from_version_id TEXT,
        created_at INTEGER NOT NULL,
        UNIQUE(scope_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_org_versions_scope
        ON organization_versions(scope_id, version DESC);

      -- Auditable administrative change log (who asked, who executed, before/after, approval).
      CREATE TABLE IF NOT EXISTS organization_changes (
        id TEXT PRIMARY KEY,
        scope_id TEXT NOT NULL,
        version_id TEXT,
        batch_id TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        requested_by TEXT,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        before_json TEXT,
        after_json TEXT,
        justification TEXT,
        approval_id TEXT,
        result TEXT NOT NULL,
        reverted_by_batch_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_org_changes_scope
        ON organization_changes(scope_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_org_changes_batch ON organization_changes(batch_id);

      -- Autonomy, independent permissions and budget per organization.
      CREATE TABLE IF NOT EXISTS governance_policies (
        scope_id TEXT PRIMARY KEY,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 12,
    name: 'v12_autonomous_operations',
    // Autonomous Operations Manager (docs/arquitetura/autonomous-operations-architecture.md):
    // versioned task contracts, independent validation evidence, Supervisor incidents with
    // recovery decisions, operational memory and the Supervisor checkpoint. Additive only.
    sql: `
      CREATE TABLE IF NOT EXISTS task_contracts (
        task_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (task_id, version)
      );

      CREATE TABLE IF NOT EXISTS contract_validations (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        contract_version INTEGER NOT NULL,
        execution_id TEXT,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_contract_validations_task
        ON contract_validations(task_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS operations_incidents (
        id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        scope_id TEXT NOT NULL,
        channel_id TEXT,
        project_id TEXT,
        workflow_run_id TEXT,
        task_id TEXT,
        kind TEXT NOT NULL,
        failure_class TEXT,
        severity TEXT NOT NULL,
        status TEXT NOT NULL,
        data_json TEXT NOT NULL,
        detected_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_ops_incidents_status ON operations_incidents(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ops_incidents_task ON operations_incidents(task_id);
      CREATE INDEX IF NOT EXISTS idx_ops_incidents_run ON operations_incidents(workflow_run_id);

      CREATE TABLE IF NOT EXISTS operational_memory (
        id TEXT PRIMARY KEY,
        scope_kind TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        mem_key TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ops_memory_lookup
        ON operational_memory(scope_kind, scope_id, kind, mem_key);
      CREATE INDEX IF NOT EXISTS idx_ops_memory_key ON operational_memory(kind, mem_key);

      CREATE TABLE IF NOT EXISTS supervisor_state (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 13,
    name: 'v13_workflow_agenda',
    // Topics the Master queued for each workflow; the CEO starts them in sequence. Additive only.
    sql: `
      CREATE TABLE IF NOT EXISTS workflow_agendas (
        workflow_id TEXT PRIMARY KEY REFERENCES workflow_definitions(id) ON DELETE CASCADE,
        enabled INTEGER NOT NULL DEFAULT 0,
        paused_reason TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflow_agenda_items (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE CASCADE,
        topic TEXT NOT NULL,
        briefing TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        position INTEGER NOT NULL,
        project_id TEXT,
        workflow_run_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_agenda_items_queue
        ON workflow_agenda_items(workflow_id, status, position);
    `,
  },
  {
    version: 14,
    name: 'v14_account_quota_snapshots',
    // Provider quota overview (docs/Reports/provider-quota-overview-report.md): the last valid
    // official reading of each signed-in account, shown after a restart and kept, marked stale,
    // when a new read fails. History keeps only readings that changed, capped per account.
    // Additive only; provider_quota_snapshots (v8) keeps its API usage and budget role. Also
    // re-creates the v13 agenda tables (IF NOT EXISTS): a preview build applied the quota schema
    // as v13, and such a database still needs them.
    sql: `
      CREATE TABLE IF NOT EXISTS account_quota_snapshots (
        account_key TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS account_quota_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_key TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        data_json TEXT NOT NULL,
        recorded_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_account_quota_history_key
        ON account_quota_history(account_key, recorded_at DESC);
      -- Agenda tables (v13), idempotent for databases that applied the quota schema as v13.

      CREATE TABLE IF NOT EXISTS workflow_agendas (
        workflow_id TEXT PRIMARY KEY REFERENCES workflow_definitions(id) ON DELETE CASCADE,
        enabled INTEGER NOT NULL DEFAULT 0,
        paused_reason TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflow_agenda_items (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE CASCADE,
        topic TEXT NOT NULL,
        briefing TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        position INTEGER NOT NULL,
        project_id TEXT,
        workflow_run_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_agenda_items_queue
        ON workflow_agenda_items(workflow_id, status, position);
    `,
  },
  {
    version: 15,
    name: 'v15_agent_activity_events',
    // OBS-ACTIVITY-01 (docs/Reports/game-experience-observability-redesign-report.md): ordered,
    // persisted timeline of what each agent really did (tasks, tools, files, approvals, replies),
    // so the Master can follow an execution with no conversation open and after a restart.
    // Additive only. `id` is the dedupe key; `sequence` the global order.
    sql: `
      CREATE TABLE IF NOT EXISTS agent_activity_events (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        timestamp INTEGER NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        profile_id TEXT,
        character_id TEXT,
        agent_id TEXT,
        provider_kind TEXT,
        session_id TEXT,
        execution_session_id TEXT,
        run_id TEXT,
        task_id TEXT,
        execution_id TEXT,
        channel_id TEXT,
        tool_name TEXT,
        tool_call_id TEXT,
        duration_ms INTEGER,
        exit_code INTEGER,
        files_json TEXT NOT NULL DEFAULT '[]',
        cwd TEXT,
        summary TEXT NOT NULL DEFAULT '',
        reliability TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_profile ON agent_activity_events(profile_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_activity_character ON agent_activity_events(character_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_activity_session ON agent_activity_events(session_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_activity_task ON agent_activity_events(task_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_activity_exec_session
        ON agent_activity_events(execution_session_id, sequence);
    `,
  },
];

/** Highest schema version this build knows how to apply. */
export const LATEST_SCHEMA_VERSION = Math.max(...MIGRATIONS.map(m => m.version));

/** Versions not yet applied to `db` (empty when up to date or when the table does not exist yet). */
export function listPendingMigrationVersions(db: Database.Database): number[] {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'")
    .get();
  if (!hasTable) {
    return MIGRATIONS.map(m => m.version);
  }
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      r => r.version
    )
  );
  return MIGRATIONS.filter(m => !applied.has(m.version)).map(m => m.version);
}

export function runDatabaseMigrations(
  db: Database.Database,
  options: { upToVersion?: number } = {}
): SchemaMigrationRecord[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; name: string; applied_at: number }>;
  const appliedSet = new Set(appliedRows.map(r => r.version));

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) {
      continue;
    }
    if (options.upToVersion !== undefined && migration.version > options.upToVersion) {
      break;
    }

    const applyTx = db.transaction(() => {
      db.exec(migration.sql);
      if (migration.rebuildsTables) {
        const broken = db.pragma('foreign_key_check') as unknown[];
        if (broken.length > 0) {
          throw new Error(
            `Migration ${migration.version} left ${broken.length} broken foreign key reference(s); rolled back.`
          );
        }
      }
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        Date.now()
      );
    });
    if (migration.rebuildsTables) {
      // PRAGMA foreign_keys is a no-op inside a transaction: toggle it around the transaction.
      const fkWasOn = Number(db.pragma('foreign_keys', { simple: true })) === 1;
      db.pragma('foreign_keys = OFF');
      try {
        applyTx();
      } finally {
        if (fkWasOn) db.pragma('foreign_keys = ON');
      }
    } else {
      applyTx();
    }
  }

  return listAppliedMigrations(db);
}

export function listAppliedMigrations(db: Database.Database): SchemaMigrationRecord[] {
  const rows = db
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; name: string; applied_at: number }>;
  return rows.map(r => ({
    version: r.version,
    name: r.name,
    appliedAt: r.applied_at,
  }));
}
