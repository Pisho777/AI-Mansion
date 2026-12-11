/**
 * Organizational & Autonomous Workflows SQLite Repository — AI MANSION
 * Transactional persistence for departments, roles, agent profiles, prompt versions,
 * workflows, projects, idempotent handoffs, deliverable versions, reviews, and schedules.
 */

import type Database from 'better-sqlite3';
import type {
  AgentAvailability,
  DeliverableStatus,
  DeliverableVersion,
  Department,
  HandoffStatus,
  OrganizationalAgentProfile,
  OrganizationalRole,
  Project,
  ProjectStatus,
  PromptScope,
  PromptVersion,
  ReviewDecision,
  ReviewDecisionStatus,
  ScheduleExecutionRecord,
  TaskHandoff,
  WorkSchedule,
  WorkflowDefinition,
  WorkflowStep,
  WorkflowVersion,
} from '@shared/types';
import { NotFoundError, ValidationError, generateUUID, sanitizeForLogging } from '@shared/utils';

export class OrganizationRepository {
  constructor(private readonly db: Database.Database) {}

  // ============================================================================
  // Departments
  // ============================================================================

  listDepartments(includeInactive = true): Department[] {
    const sql = includeInactive
      ? 'SELECT * FROM departments ORDER BY name ASC'
      : 'SELECT * FROM departments WHERE active = 1 ORDER BY name ASC';
    const rows = this.db.prepare(sql).all() as Array<Record<string, unknown>>;
    return rows.map(r => this.hydrateDepartment(r));
  }

  getDepartment(id: string): Department | null {
    const row = this.db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
    return row ? this.hydrateDepartment(row) : null;
  }

  saveDepartment(
    input: Omit<Department, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): Department {
    const now = Date.now();
    const id = input.id?.trim() ? input.id.trim() : generateUUID();
    const existing = this.getDepartment(id);

    const nameDuplicate = this.db
      .prepare('SELECT id FROM departments WHERE lower(name) = lower(?) AND id != ?')
      .get(input.name.trim(), id) as { id: string } | undefined;
    if (nameDuplicate) {
      throw new ValidationError(`Já existe um departamento chamado "${input.name.trim()}"`);
    }

    const record: Department = {
      id,
      name: input.name.trim(),
      description: input.description,
      managerProfileId: input.managerProfileId,
      workflowIds: [...input.workflowIds],
      settings: input.settings,
      active: input.active,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO departments (
           id, name, description, manager_profile_id, workflow_ids_json, settings_json, active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           manager_profile_id = excluded.manager_profile_id,
           workflow_ids_json = excluded.workflow_ids_json,
           settings_json = excluded.settings_json,
           active = excluded.active,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.name,
        record.description,
        record.managerProfileId ?? null,
        JSON.stringify(record.workflowIds),
        JSON.stringify(sanitizeForLogging(record.settings)),
        record.active ? 1 : 0,
        record.createdAt,
        record.updatedAt
      );

    return record;
  }

  setDepartmentActive(id: string, active: boolean): Department {
    const existing = this.getDepartment(id);
    if (!existing) {
      throw new NotFoundError('Department', id);
    }
    const updatedAt = Date.now();
    this.db
      .prepare('UPDATE departments SET active = ?, updated_at = ? WHERE id = ?')
      .run(active ? 1 : 0, updatedAt, id);
    return { ...existing, active, updatedAt };
  }

  deleteDepartment(id: string): boolean {
    const existing = this.getDepartment(id);
    if (!existing) {
      return false;
    }

    const refs = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM organizational_agents WHERE department_id = ?) AS agents_cnt,
           (SELECT COUNT(*) FROM projects WHERE department_id = ?) AS projects_cnt,
           (SELECT COUNT(*) FROM workflow_definitions WHERE department_id = ?) AS workflows_cnt,
           (SELECT COUNT(*) FROM organizational_roles WHERE department_id = ?) AS roles_cnt`
      )
      .get(id, id, id, id) as {
      agents_cnt: number;
      projects_cnt: number;
      workflows_cnt: number;
      roles_cnt: number;
    };

    const totalRefs = refs.agents_cnt + refs.projects_cnt + refs.workflows_cnt + refs.roles_cnt;
    if (totalRefs > 0) {
      throw new ValidationError(
        `Departamento "${existing.name}" possui referências ativas/históricas (${totalRefs}). Desative-o em vez de excluir.`
      );
    }

    const res = this.db.prepare('DELETE FROM departments WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ============================================================================
  // Organizational Roles
  // ============================================================================

  listRoles(includeInactive = true): OrganizationalRole[] {
    const sql = includeInactive
      ? 'SELECT data_json FROM organizational_roles ORDER BY name ASC'
      : 'SELECT data_json FROM organizational_roles WHERE active = 1 ORDER BY name ASC';
    const rows = this.db.prepare(sql).all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as OrganizationalRole);
  }

  getRole(id: string): OrganizationalRole | null {
    const row = this.db
      .prepare('SELECT data_json FROM organizational_roles WHERE id = ?')
      .get(id) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as OrganizationalRole) : null;
  }

  saveRole(
    input: Omit<OrganizationalRole, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): OrganizationalRole {
    const now = Date.now();
    const id = input.id?.trim() ? input.id.trim() : generateUUID();
    const existing = this.getRole(id);

    const dup = this.db
      .prepare('SELECT id FROM organizational_roles WHERE lower(name) = lower(?) AND id != ?')
      .get(input.name.trim(), id) as { id: string } | undefined;
    if (dup) {
      throw new ValidationError(`Já existe um cargo chamado "${input.name.trim()}"`);
    }

    if (input.superiorRoleId && input.superiorRoleId === id) {
      throw new ValidationError('Um cargo não pode ser superior de si mesmo');
    }
    if (input.departmentId && !this.getDepartment(input.departmentId)) {
      throw new NotFoundError('Department', input.departmentId);
    }

    const record: OrganizationalRole = {
      ...input,
      id,
      name: input.name.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO organizational_roles (
           id, name, description, department_id, superior_role_id, is_supervisor_role, data_json, active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           department_id = excluded.department_id,
           superior_role_id = excluded.superior_role_id,
           is_supervisor_role = excluded.is_supervisor_role,
           data_json = excluded.data_json,
           active = excluded.active,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.name,
        record.description,
        record.departmentId ?? null,
        record.superiorRoleId ?? null,
        record.isSupervisorRole ? 1 : 0,
        JSON.stringify(record),
        record.active ? 1 : 0,
        record.createdAt,
        record.updatedAt
      );

    return record;
  }

  setRoleActive(id: string, active: boolean): OrganizationalRole {
    const existing = this.getRole(id);
    if (!existing) {
      throw new NotFoundError('OrganizationalRole', id);
    }
    return this.saveRole({ ...existing, active });
  }

  cloneRole(id: string, newName?: string): OrganizationalRole {
    const source = this.getRole(id);
    if (!source) {
      throw new NotFoundError('OrganizationalRole', id);
    }

    let candidateName = newName?.trim() ? newName.trim() : `${source.name} (Cópia)`;
    let suffix = 2;
    while (
      this.db
        .prepare('SELECT id FROM organizational_roles WHERE lower(name) = lower(?)')
        .get(candidateName)
    ) {
      candidateName = newName?.trim()
        ? `${newName.trim()} (${suffix})`
        : `${source.name} (Cópia ${suffix})`;
      suffix++;
    }

    return this.saveRole({
      name: candidateName,
      description: source.description,
      roleCategory: source.roleCategory,
      responsibilities: [...source.responsibilities],
      systemInstructions: source.systemInstructions,
      requiredCapabilities: source.requiredCapabilities
        ? [...source.requiredCapabilities]
        : undefined,
      requiredSkills: [...source.requiredSkills],
      recommendedSkills: [...source.recommendedSkills],
      allowedTools: [...source.allowedTools],
      permissionBaseline: JSON.parse(
        JSON.stringify(source.permissionBaseline)
      ) as OrganizationalRole['permissionBaseline'],
      expectedInputFormat: source.expectedInputFormat,
      expectedOutputFormat: source.expectedOutputFormat,
      completionCriteria: [...source.completionCriteria],
      qualityCriteria: [...source.qualityCriteria],
      executionLimits: { ...source.executionLimits },
      superiorRoleId: source.superiorRoleId,
      substituteRoleIds: source.substituteRoleIds ? [...source.substituteRoleIds] : undefined,
      departmentId: source.departmentId,
      isSupervisorRole: source.isSupervisorRole,
      canReceiveTasks: source.canReceiveTasks,
      canReviewDeliverables: source.canReviewDeliverables,
      active: true,
    });
  }

  deleteRole(id: string): boolean {
    const existing = this.getRole(id);
    if (!existing) return false;

    const refs = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM organizational_agents WHERE role_id = ?) AS agents_cnt,
           (SELECT COUNT(*) FROM workflow_steps ws
              JOIN workflow_versions wv ON wv.id = ws.workflow_version_id
              JOIN workflow_definitions wd ON wd.id = wv.workflow_id AND wd.current_version = wv.version
             WHERE ws.role_id = ?) AS steps_cnt,
           (SELECT COUNT(*) FROM tasks WHERE json_extract(data_json, '$.roleId') = ?) AS tasks_cnt,
           (SELECT COUNT(*) FROM task_handoffs
             WHERE json_extract(data_json, '$.fromRoleId') = ?
                OR json_extract(data_json, '$.toRoleId') = ?) AS handoffs_cnt`
      )
      .get(id, id, id, id, id) as {
      agents_cnt: number;
      steps_cnt: number;
      tasks_cnt: number;
      handoffs_cnt: number;
    };
    const total = refs.agents_cnt + refs.steps_cnt + refs.tasks_cnt + refs.handoffs_cnt;
    if (total > 0) {
      throw new ValidationError(
        `Cargo "${existing.name}" possui referências ou histórico (${refs.agents_cnt} agentes, ${refs.steps_cnt} etapas atuais, ${refs.tasks_cnt} tarefas, ${refs.handoffs_cnt} handoffs). Desative-o para preservar histórico.`
      );
    }

    const res = this.db.prepare('DELETE FROM organizational_roles WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ============================================================================
  // Organizational Agent Profiles
  // ============================================================================

  listAgentProfiles(filter?: {
    departmentId?: string;
    roleId?: string;
    includeInactive?: boolean;
  }): OrganizationalAgentProfile[] {
    const clauses: string[] = [];
    const args: unknown[] = [];

    if (!filter?.includeInactive) {
      clauses.push('active = 1');
    }
    if (filter?.departmentId) {
      clauses.push('department_id = ?');
      args.push(filter.departmentId);
    }
    if (filter?.roleId) {
      clauses.push('role_id = ?');
      args.push(filter.roleId);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT data_json FROM organizational_agents ${whereSql} ORDER BY name ASC`)
      .all(...args) as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as OrganizationalAgentProfile);
  }

  getAgentProfile(id: string): OrganizationalAgentProfile | null {
    const row = this.db
      .prepare('SELECT data_json FROM organizational_agents WHERE id = ?')
      .get(id) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as OrganizationalAgentProfile) : null;
  }

  saveAgentProfile(
    input: Omit<OrganizationalAgentProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): OrganizationalAgentProfile {
    const now = Date.now();
    const id = input.id?.trim() ? input.id.trim() : generateUUID();
    const existing = this.getAgentProfile(id);

    if (input.departmentId && !this.getDepartment(input.departmentId)) {
      throw new NotFoundError('Department', input.departmentId);
    }
    if (input.roleId && !this.getRole(input.roleId)) {
      throw new NotFoundError('OrganizationalRole', input.roleId);
    }
    if (input.supervisorProfileId) {
      if (input.supervisorProfileId === id) {
        throw new ValidationError('Um agente não pode supervisionar a si mesmo');
      }
      if (!this.getAgentProfile(input.supervisorProfileId)) {
        throw new NotFoundError('SupervisorAgentProfile', input.supervisorProfileId);
      }
    }
    if (input.characterId) {
      const charRow = this.db
        .prepare('SELECT id FROM characters WHERE id = ?')
        .get(input.characterId) as { id: string } | undefined;
      if (!charRow) {
        throw new NotFoundError('Character', input.characterId);
      }
    }

    const record: OrganizationalAgentProfile = {
      ...input,
      id,
      name: input.name.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO organizational_agents (
           id, name, description, department_id, role_id, provider_adapter_id, external_agent_id,
           model_id, supervisor_profile_id, character_id, workstation_id, availability, data_json,
           active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           department_id = excluded.department_id,
           role_id = excluded.role_id,
           provider_adapter_id = excluded.provider_adapter_id,
           external_agent_id = excluded.external_agent_id,
           model_id = excluded.model_id,
           supervisor_profile_id = excluded.supervisor_profile_id,
           character_id = excluded.character_id,
           workstation_id = excluded.workstation_id,
           availability = excluded.availability,
           data_json = excluded.data_json,
           active = excluded.active,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.name,
        record.description,
        record.departmentId ?? null,
        record.roleId ?? null,
        record.providerAdapterId,
        record.externalAgentId ?? null,
        record.modelId ?? null,
        record.supervisorProfileId ?? null,
        record.characterId ?? null,
        record.workstationId ?? null,
        record.availability,
        JSON.stringify(record),
        record.active ? 1 : 0,
        record.createdAt,
        record.updatedAt
      );

    return record;
  }

  setAgentProfileAvailability(
    id: string,
    availability: AgentAvailability
  ): OrganizationalAgentProfile {
    const existing = this.getAgentProfile(id);
    if (!existing) {
      throw new NotFoundError('OrganizationalAgentProfile', id);
    }
    return this.saveAgentProfile({ ...existing, availability });
  }

  setAgentProfileActive(id: string, active: boolean): OrganizationalAgentProfile {
    const existing = this.getAgentProfile(id);
    if (!existing) {
      throw new NotFoundError('OrganizationalAgentProfile', id);
    }
    return this.saveAgentProfile({
      ...existing,
      active,
      availability: active
        ? existing.availability === 'disabled'
          ? 'available'
          : existing.availability
        : 'disabled',
    });
  }

  deleteAgentProfile(id: string): boolean {
    const existing = this.getAgentProfile(id);
    if (!existing) return false;

    const refs = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM deliverable_versions WHERE agent_profile_id = ?) AS deliv_cnt,
           (SELECT COUNT(*) FROM review_decisions WHERE reviewer_profile_id = ?) AS rev_cnt,
           (SELECT COUNT(*) FROM task_handoffs WHERE from_agent_profile_id = ? OR to_agent_profile_id = ?) AS handoff_cnt,
           (SELECT COUNT(*) FROM projects WHERE supervisor_profile_id = ?) AS proj_cnt,
           (SELECT COUNT(*) FROM project_members WHERE agent_profile_id = ?) AS pm_cnt,
           (SELECT COUNT(*) FROM workflow_steps WHERE assignee_profile_id = ? OR supervisor_profile_id = ?) AS wf_cnt`
      )
      .get(id, id, id, id, id, id, id, id) as Record<string, number>;

    const total = Object.values(refs).reduce((acc, n) => acc + n, 0);
    if (total > 0) {
      throw new ValidationError(
        `Perfil "${existing.name}" possui histórico ou vínculos organizacionais (${total}). Desative o agente sem perder o histórico.`
      );
    }

    const res = this.db.prepare('DELETE FROM organizational_agents WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // ============================================================================
  // Prompt Versions (Immutable History)
  // ============================================================================

  savePromptVersion(input: {
    scope: PromptScope;
    targetId: string;
    content: string;
    changeSummary: string;
    author: string;
    restoredFromVersionId?: string;
    contentHash: string;
  }): PromptVersion {
    const tx = this.db.transaction(() => {
      const row = this.db
        .prepare(
          'SELECT COALESCE(MAX(version), 0) AS max_ver FROM prompt_versions WHERE scope = ? AND target_id = ?'
        )
        .get(input.scope, input.targetId) as { max_ver: number };
      const nextVersion = row.max_ver + 1;

      const record: PromptVersion = {
        id: generateUUID(),
        scope: input.scope,
        targetId: input.targetId,
        version: nextVersion,
        content: input.content,
        changeSummary: input.changeSummary,
        author: input.author,
        restoredFromVersionId: input.restoredFromVersionId,
        contentHash: input.contentHash,
        createdAt: Date.now(),
      };

      this.db
        .prepare(
          `INSERT INTO prompt_versions (
             id, scope, target_id, version, content, change_summary, author,
             restored_from_version_id, content_hash, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.scope,
          record.targetId,
          record.version,
          record.content,
          record.changeSummary,
          record.author,
          record.restoredFromVersionId ?? null,
          record.contentHash,
          record.createdAt
        );

      return record;
    });

    return tx();
  }

  getPromptVersion(versionId: string): PromptVersion | null {
    const row = this.db.prepare('SELECT * FROM prompt_versions WHERE id = ?').get(versionId) as
      Record<string, unknown> | undefined;
    return row ? this.hydratePromptVersion(row) : null;
  }

  getLatestPromptVersion(scope: PromptScope, targetId: string): PromptVersion | null {
    const row = this.db
      .prepare(
        'SELECT * FROM prompt_versions WHERE scope = ? AND target_id = ? ORDER BY version DESC LIMIT 1'
      )
      .get(scope, targetId) as Record<string, unknown> | undefined;
    return row ? this.hydratePromptVersion(row) : null;
  }

  listPromptVersions(scope?: PromptScope, targetId?: string, limit = 100): PromptVersion[] {
    let rows: Array<Record<string, unknown>>;
    if (scope && targetId) {
      rows = this.db
        .prepare(
          'SELECT * FROM prompt_versions WHERE scope = ? AND target_id = ? ORDER BY version DESC LIMIT ?'
        )
        .all(scope, targetId, limit) as Array<Record<string, unknown>>;
    } else if (scope) {
      rows = this.db
        .prepare('SELECT * FROM prompt_versions WHERE scope = ? ORDER BY created_at DESC LIMIT ?')
        .all(scope, limit) as Array<Record<string, unknown>>;
    } else {
      rows = this.db
        .prepare('SELECT * FROM prompt_versions ORDER BY created_at DESC LIMIT ?')
        .all(limit) as Array<Record<string, unknown>>;
    }
    return rows.map(r => this.hydratePromptVersion(r));
  }

  // ============================================================================
  // Workflows & Versions
  // ============================================================================

  listWorkflows(includeInactive = true): WorkflowDefinition[] {
    const sql = includeInactive
      ? 'SELECT data_json FROM workflow_definitions ORDER BY updated_at DESC'
      : 'SELECT data_json FROM workflow_definitions WHERE active = 1 ORDER BY updated_at DESC';
    const rows = this.db.prepare(sql).all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as WorkflowDefinition);
  }

  getWorkflow(id: string): WorkflowDefinition | null {
    const row = this.db
      .prepare('SELECT data_json FROM workflow_definitions WHERE id = ?')
      .get(id) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as WorkflowDefinition) : null;
  }

  getWorkflowVersion(workflowId: string, version?: number): WorkflowVersion | null {
    const row = (
      version !== undefined
        ? this.db
            .prepare('SELECT * FROM workflow_versions WHERE workflow_id = ? AND version = ?')
            .get(workflowId, version)
        : this.db
            .prepare(
              'SELECT * FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC LIMIT 1'
            )
            .get(workflowId)
    ) as Record<string, unknown> | undefined;
    return row ? this.hydrateWorkflowVersion(row) : null;
  }

  listWorkflowVersions(workflowId: string): WorkflowVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC')
      .all(workflowId) as Array<Record<string, unknown>>;
    return rows.map(r => this.hydrateWorkflowVersion(r));
  }

  saveWorkflow(
    input: Omit<WorkflowDefinition, 'id' | 'currentVersion' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      changelog?: string;
      createdBy?: string;
    }
  ): WorkflowDefinition {
    const tx = this.db.transaction(() => {
      const now = Date.now();
      const id = input.id?.trim() ? input.id.trim() : generateUUID();
      const existing = this.getWorkflow(id);

      if (input.departmentId && !this.getDepartment(input.departmentId)) {
        throw new NotFoundError('Department', input.departmentId);
      }
      if (
        input.defaultSupervisorProfileId &&
        !this.getAgentProfile(input.defaultSupervisorProfileId)
      ) {
        throw new NotFoundError('SupervisorAgentProfile', input.defaultSupervisorProfileId);
      }

      const nextVersion = existing ? existing.currentVersion + 1 : 1;
      const stepsNormalized: WorkflowStep[] = input.steps.map(step => ({
        ...step,
        orderIndex: step.orderIndex,
      }));

      const workflow: WorkflowDefinition = {
        id,
        name: input.name.trim(),
        description: input.description,
        departmentId: input.departmentId,
        defaultSupervisorProfileId: input.defaultSupervisorProfileId,
        isTemplate: input.isTemplate,
        active: input.active,
        currentVersion: nextVersion,
        steps: stepsNormalized,
        maxRevisions: input.maxRevisions,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      this.db
        .prepare(
          `INSERT INTO workflow_definitions (
             id, name, description, department_id, default_supervisor_profile_id,
             is_template, active, current_version, max_revisions, data_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             description = excluded.description,
             department_id = excluded.department_id,
             default_supervisor_profile_id = excluded.default_supervisor_profile_id,
             is_template = excluded.is_template,
             active = excluded.active,
             current_version = excluded.current_version,
             max_revisions = excluded.max_revisions,
             data_json = excluded.data_json,
             updated_at = excluded.updated_at`
        )
        .run(
          workflow.id,
          workflow.name,
          workflow.description,
          workflow.departmentId ?? null,
          workflow.defaultSupervisorProfileId ?? null,
          workflow.isTemplate ? 1 : 0,
          workflow.active ? 1 : 0,
          workflow.currentVersion,
          workflow.maxRevisions,
          JSON.stringify(workflow),
          workflow.createdAt,
          workflow.updatedAt
        );

      const versionId = generateUUID();
      this.db
        .prepare(
          `INSERT INTO workflow_versions (id, workflow_id, version, changelog, steps_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          versionId,
          workflow.id,
          workflow.currentVersion,
          input.changelog ?? (existing ? 'Atualização de workflow' : 'Versão inicial'),
          JSON.stringify(stepsNormalized),
          input.createdBy ?? 'master',
          now
        );

      const insertStep = this.db.prepare(
        `INSERT INTO workflow_steps (
           id, workflow_version_id, step_key, order_index, step_type, assignee_type,
           assignee_profile_id, role_id, supervisor_profile_id, data_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const step of stepsNormalized) {
        insertStep.run(
          generateUUID(),
          versionId,
          step.key,
          step.orderIndex,
          step.stepType,
          step.assigneeType,
          step.assigneeProfileId ?? null,
          step.roleId ?? null,
          step.supervisorProfileId ?? null,
          JSON.stringify(step)
        );
      }

      return workflow;
    });

    return tx();
  }

  setWorkflowActive(id: string, active: boolean): WorkflowDefinition {
    const existing = this.getWorkflow(id);
    if (!existing) {
      throw new NotFoundError('WorkflowDefinition', id);
    }
    const updated: WorkflowDefinition = { ...existing, active, updatedAt: Date.now() };
    this.db
      .prepare(
        'UPDATE workflow_definitions SET active = ?, data_json = ?, updated_at = ? WHERE id = ?'
      )
      .run(active ? 1 : 0, JSON.stringify(updated), updated.updatedAt, id);
    return updated;
  }

  cloneWorkflowTemplate(
    templateId: string,
    overrides?: { name?: string; departmentId?: string; isTemplate?: boolean }
  ): WorkflowDefinition {
    const source = this.getWorkflow(templateId);
    if (!source) {
      throw new NotFoundError('WorkflowDefinition', templateId);
    }
    return this.saveWorkflow({
      name: overrides?.name?.trim() ? overrides.name.trim() : `${source.name} (Cópia)`,
      description: source.description,
      departmentId: overrides?.departmentId ?? source.departmentId,
      defaultSupervisorProfileId: source.defaultSupervisorProfileId,
      isTemplate: overrides?.isTemplate ?? false,
      active: true,
      steps: source.steps.map(s => ({ ...s })),
      maxRevisions: source.maxRevisions,
      changelog: `Clonado do modelo ${source.name} (v${source.currentVersion})`,
      createdBy: 'master',
    });
  }

  // ============================================================================
  // Projects & Members
  // ============================================================================

  listProjects(filter?: { departmentId?: string; status?: ProjectStatus }): Project[] {
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (filter?.departmentId) {
      clauses.push('department_id = ?');
      args.push(filter.departmentId);
    }
    if (filter?.status) {
      clauses.push('status = ?');
      args.push(filter.status);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT data_json FROM projects ${whereSql} ORDER BY updated_at DESC`)
      .all(...args) as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as Project);
  }

  getProject(id: string): Project | null {
    const row = this.db.prepare('SELECT data_json FROM projects WHERE id = ?').get(id) as
      { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as Project) : null;
  }

  saveProject(input: Omit<Project, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Project {
    const tx = this.db.transaction(() => {
      const now = Date.now();
      const id = input.id?.trim() ? input.id.trim() : generateUUID();
      const existing = this.getProject(id);

      if (input.departmentId && !this.getDepartment(input.departmentId)) {
        throw new NotFoundError('Department', input.departmentId);
      }
      if (input.supervisorProfileId && !this.getAgentProfile(input.supervisorProfileId)) {
        throw new NotFoundError('SupervisorAgentProfile', input.supervisorProfileId);
      }
      if (input.workflowId && !this.getWorkflow(input.workflowId)) {
        throw new NotFoundError('WorkflowDefinition', input.workflowId);
      }

      const uniqueMembers = Array.from(new Set(input.memberProfileIds));
      for (const memberId of uniqueMembers) {
        if (!this.getAgentProfile(memberId)) {
          throw new NotFoundError('OrganizationalAgentProfile', memberId);
        }
      }

      const project: Project = {
        ...input,
        id,
        name: input.name.trim(),
        memberProfileIds: uniqueMembers,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      this.db
        .prepare(
          `INSERT INTO projects (
             id, name, description, objective, department_id, supervisor_profile_id,
             workflow_id, workflow_version, workspace_root, status, data_json,
             created_at, updated_at, started_at, completed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             description = excluded.description,
             objective = excluded.objective,
             department_id = excluded.department_id,
             supervisor_profile_id = excluded.supervisor_profile_id,
             workflow_id = excluded.workflow_id,
             workflow_version = excluded.workflow_version,
             workspace_root = excluded.workspace_root,
             status = excluded.status,
             data_json = excluded.data_json,
             updated_at = excluded.updated_at,
             started_at = excluded.started_at,
             completed_at = excluded.completed_at`
        )
        .run(
          project.id,
          project.name,
          project.description,
          project.objective,
          project.departmentId ?? null,
          project.supervisorProfileId ?? null,
          project.workflowId ?? null,
          project.workflowVersion ?? null,
          project.workspaceRoot ?? null,
          project.status,
          JSON.stringify(project),
          project.createdAt,
          project.updatedAt,
          project.startedAt ?? null,
          project.completedAt ?? null
        );

      this.db.prepare('DELETE FROM project_members WHERE project_id = ?').run(project.id);
      const insertMember = this.db.prepare(
        'INSERT INTO project_members (project_id, agent_profile_id, added_at) VALUES (?, ?, ?)'
      );
      for (const memberId of uniqueMembers) {
        insertMember.run(project.id, memberId, now);
      }

      return project;
    });

    return tx();
  }

  // ============================================================================
  // Idempotent Task Handoffs
  // ============================================================================

  createHandoffIdempotent(input: Omit<TaskHandoff, 'id' | 'createdAt' | 'updatedAt'>): {
    handoff: TaskHandoff;
    created: boolean;
  } {
    const tx = this.db.transaction(() => {
      const existingRow = this.db
        .prepare('SELECT data_json FROM task_handoffs WHERE idempotency_key = ?')
        .get(input.idempotencyKey) as { data_json: string } | undefined;
      if (existingRow) {
        return {
          handoff: JSON.parse(existingRow.data_json) as TaskHandoff,
          created: false,
        };
      }

      const now = Date.now();
      const handoff: TaskHandoff = {
        ...input,
        id: generateUUID(),
        createdAt: now,
        updatedAt: now,
      };

      this.db
        .prepare(
          `INSERT INTO task_handoffs (
             id, idempotency_key, project_id, workflow_id, workflow_version, workflow_run_id,
             from_task_id, to_task_id, from_execution_id, deliverable_version_id,
             from_agent_profile_id, to_agent_profile_id, status, data_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          handoff.id,
          handoff.idempotencyKey,
          handoff.projectId ?? null,
          handoff.workflowId ?? null,
          handoff.workflowVersion ?? null,
          handoff.workflowRunId ?? null,
          handoff.fromTaskId,
          handoff.toTaskId,
          handoff.fromExecutionId ?? null,
          handoff.deliverableVersionId ?? null,
          handoff.fromAgentProfileId ?? null,
          handoff.toAgentProfileId ?? null,
          handoff.status,
          JSON.stringify(handoff),
          handoff.createdAt,
          handoff.updatedAt
        );

      return { handoff, created: true };
    });

    return tx();
  }

  updateHandoff(
    id: string,
    patch: {
      status?: HandoffStatus;
      toAgentProfileId?: string;
      toAdapterId?: string;
      failureReason?: string;
    }
  ): TaskHandoff | null {
    const existing = this.getHandoff(id);
    if (!existing) return null;

    const updated: TaskHandoff = {
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    };

    this.db
      .prepare(
        `UPDATE task_handoffs
         SET status = ?, to_agent_profile_id = ?, data_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        updated.status,
        updated.toAgentProfileId ?? null,
        JSON.stringify(updated),
        updated.updatedAt,
        id
      );

    return updated;
  }

  getHandoff(id: string): TaskHandoff | null {
    const row = this.db.prepare('SELECT data_json FROM task_handoffs WHERE id = ?').get(id) as
      { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as TaskHandoff) : null;
  }

  listHandoffs(filter?: {
    projectId?: string;
    workflowRunId?: string;
    toTaskId?: string;
    fromTaskId?: string;
    limit?: number;
  }): TaskHandoff[] {
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (filter?.projectId) {
      clauses.push('project_id = ?');
      args.push(filter.projectId);
    }
    if (filter?.workflowRunId) {
      clauses.push('workflow_run_id = ?');
      args.push(filter.workflowRunId);
    }
    if (filter?.toTaskId) {
      clauses.push('to_task_id = ?');
      args.push(filter.toTaskId);
    }
    if (filter?.fromTaskId) {
      clauses.push('from_task_id = ?');
      args.push(filter.fromTaskId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = filter?.limit ?? 200;
    const rows = this.db
      .prepare(`SELECT data_json FROM task_handoffs ${whereSql} ORDER BY created_at DESC LIMIT ?`)
      .all(...args, limit) as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as TaskHandoff);
  }

  // ============================================================================
  // Deliverable Versions (Immutable)
  // ============================================================================

  createDeliverableVersion(
    input: Omit<DeliverableVersion, 'id' | 'version' | 'createdAt'>
  ): DeliverableVersion {
    const tx = this.db.transaction(() => {
      const row = this.db
        .prepare(
          'SELECT COALESCE(MAX(version), 0) AS max_ver FROM deliverable_versions WHERE task_id = ?'
        )
        .get(input.taskId) as { max_ver: number };
      const version = row.max_ver + 1;

      const record: DeliverableVersion = {
        ...input,
        status: input.status ?? 'submitted',
        id: generateUUID(),
        version,
        createdAt: Date.now(),
      };

      this.db
        .prepare(
          `INSERT INTO deliverable_versions (
             id, project_id, task_id, execution_id, workflow_run_id, agent_profile_id, adapter_id,
             version, status, superseded_by_version_id, data_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.projectId ?? null,
          record.taskId,
          record.executionId ?? null,
          record.workflowRunId ?? null,
          record.agentProfileId ?? null,
          record.adapterId,
          record.version,
          record.status ?? 'submitted',
          record.supersededByVersionId ?? null,
          JSON.stringify(record),
          record.createdAt
        );

      // Supersede prior non-superseded versions for the same task cleanly while preserving immutable payloads
      this.db
        .prepare(
          `UPDATE deliverable_versions
             SET status = 'superseded', superseded_by_version_id = ?
           WHERE task_id = ? AND id != ? AND status IN ('submitted', 'revision_requested', 'approved')`
        )
        .run(record.id, record.taskId, record.id);

      return record;
    });

    return tx();
  }

  updateDeliverableStatus(
    id: string,
    status: DeliverableStatus,
    supersededByVersionId?: string
  ): void {
    this.db
      .prepare(
        `UPDATE deliverable_versions
           SET status = ?, superseded_by_version_id = COALESCE(?, superseded_by_version_id)
         WHERE id = ?`
      )
      .run(status, supersededByVersionId ?? null, id);
  }

  listDeliverableVersions(filter?: {
    taskId?: string;
    projectId?: string;
    workflowRunId?: string;
    limit?: number;
  }): DeliverableVersion[] {
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (filter?.taskId) {
      clauses.push('task_id = ?');
      args.push(filter.taskId);
    }
    if (filter?.projectId) {
      clauses.push('project_id = ?');
      args.push(filter.projectId);
    }
    if (filter?.workflowRunId) {
      clauses.push('workflow_run_id = ?');
      args.push(filter.workflowRunId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT data_json, status, superseded_by_version_id FROM deliverable_versions ${whereSql} ORDER BY created_at DESC, version DESC LIMIT ?`
      )
      .all(...args, filter?.limit ?? 200) as Array<{
      data_json: string;
      status?: string | null;
      superseded_by_version_id?: string | null;
    }>;
    return rows.map(r => {
      const parsed = JSON.parse(r.data_json) as DeliverableVersion;
      return {
        ...parsed,
        status: (r.status as DeliverableStatus | undefined) ?? parsed.status ?? 'submitted',
        supersededByVersionId:
          r.superseded_by_version_id ?? parsed.supersededByVersionId ?? undefined,
      };
    });
  }

  // ============================================================================
  // Review Decisions (Immutable)
  // ============================================================================

  appendReviewDecision(input: Omit<ReviewDecision, 'id' | 'createdAt'>): ReviewDecision {
    const record: ReviewDecision = {
      ...input,
      id: generateUUID(),
      createdAt: Date.now(),
    };

    this.db
      .prepare(
        `INSERT INTO review_decisions (
           id, task_id, project_id, deliverable_version_id, execution_id, workflow_run_id,
           decision, reviewer_type, reviewer_profile_id, attempt, data_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.taskId,
        record.projectId ?? null,
        record.deliverableVersionId ?? null,
        record.executionId ?? null,
        record.workflowRunId ?? null,
        record.decision,
        record.reviewerType,
        record.reviewerProfileId ?? null,
        record.attempt,
        JSON.stringify(record),
        record.createdAt
      );

    return record;
  }

  listReviewDecisions(filter?: {
    taskId?: string;
    projectId?: string;
    workflowRunId?: string;
    decision?: ReviewDecisionStatus;
    limit?: number;
  }): ReviewDecision[] {
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (filter?.taskId) {
      clauses.push('task_id = ?');
      args.push(filter.taskId);
    }
    if (filter?.projectId) {
      clauses.push('project_id = ?');
      args.push(filter.projectId);
    }
    if (filter?.workflowRunId) {
      clauses.push('workflow_run_id = ?');
      args.push(filter.workflowRunId);
    }
    if (filter?.decision) {
      clauses.push('decision = ?');
      args.push(filter.decision);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT data_json FROM review_decisions ${whereSql} ORDER BY created_at DESC LIMIT ?`
      )
      .all(...args, filter?.limit ?? 200) as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as ReviewDecision);
  }

  // ============================================================================
  // Continuous Schedules & Executions
  // ============================================================================

  listSchedules(onlyActive = false): WorkSchedule[] {
    const sql = onlyActive
      ? 'SELECT data_json FROM work_schedules WHERE active = 1 ORDER BY updated_at DESC'
      : 'SELECT data_json FROM work_schedules ORDER BY updated_at DESC';
    const rows = this.db.prepare(sql).all() as Array<{ data_json: string }>;
    return rows.map(r => JSON.parse(r.data_json) as WorkSchedule);
  }

  getSchedule(id: string): WorkSchedule | null {
    const row = this.db.prepare('SELECT data_json FROM work_schedules WHERE id = ?').get(id) as
      { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as WorkSchedule) : null;
  }

  saveSchedule(
    input: Omit<WorkSchedule, 'id' | 'runCount' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      runCount?: number;
    }
  ): WorkSchedule {
    const now = Date.now();
    const id = input.id?.trim() ? input.id.trim() : generateUUID();
    const existing = this.getSchedule(id);

    const record: WorkSchedule = {
      ...input,
      id,
      name: input.name.trim(),
      runCount: input.runCount ?? existing?.runCount ?? 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO work_schedules (
           id, name, project_id, workflow_id, department_id, supervisor_profile_id,
           active, next_run_at, last_run_at, data_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           project_id = excluded.project_id,
           workflow_id = excluded.workflow_id,
           department_id = excluded.department_id,
           supervisor_profile_id = excluded.supervisor_profile_id,
           active = excluded.active,
           next_run_at = excluded.next_run_at,
           last_run_at = excluded.last_run_at,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        record.id,
        record.name,
        record.projectId ?? null,
        record.workflowId ?? null,
        record.departmentId ?? null,
        record.supervisorProfileId ?? null,
        record.active ? 1 : 0,
        record.nextRunAt ?? null,
        record.lastRunAt ?? null,
        JSON.stringify(record),
        record.createdAt,
        record.updatedAt
      );

    return record;
  }

  deleteSchedule(id: string): boolean {
    const res = this.db.prepare('DELETE FROM work_schedules WHERE id = ?').run(id);
    return res.changes > 0;
  }

  recordScheduleExecution(input: Omit<ScheduleExecutionRecord, 'id'>): ScheduleExecutionRecord {
    const record: ScheduleExecutionRecord = {
      ...input,
      id: generateUUID(),
    };
    this.db
      .prepare(
        `INSERT INTO schedule_executions (
           id, schedule_id, workflow_run_id, root_group_id, status, message, triggered_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.scheduleId,
        record.workflowRunId ?? null,
        record.rootGroupId ?? null,
        record.status,
        record.message ?? null,
        record.triggeredAt
      );
    return record;
  }

  listScheduleExecutions(scheduleId?: string, limit = 100): ScheduleExecutionRecord[] {
    const rows = (
      scheduleId
        ? this.db
            .prepare(
              'SELECT * FROM schedule_executions WHERE schedule_id = ? ORDER BY triggered_at DESC LIMIT ?'
            )
            .all(scheduleId, limit)
        : this.db
            .prepare('SELECT * FROM schedule_executions ORDER BY triggered_at DESC LIMIT ?')
            .all(limit)
    ) as Array<Record<string, unknown>>;

    return rows.map(r => ({
      id: r.id as string,
      scheduleId: r.schedule_id as string,
      workflowRunId: (r.workflow_run_id as string | null) ?? undefined,
      rootGroupId: (r.root_group_id as string | null) ?? undefined,
      status: r.status as ScheduleExecutionRecord['status'],
      message: (r.message as string | null) ?? undefined,
      triggeredAt: r.triggered_at as number,
    }));
  }

  // ============================================================================
  // Hydration Helpers
  // ============================================================================

  private hydrateDepartment(r: Record<string, unknown>): Department {
    return {
      id: r.id as string,
      name: r.name as string,
      description: typeof r.description === 'string' ? r.description : '',
      managerProfileId: (r.manager_profile_id as string | null) ?? undefined,
      workflowIds: JSON.parse((r.workflow_ids_json as string) || '[]') as string[],
      settings: JSON.parse((r.settings_json as string) || '{}') as Department['settings'],
      active: Boolean(r.active),
      createdAt: r.created_at as number,
      updatedAt: r.updated_at as number,
    };
  }

  private hydratePromptVersion(r: Record<string, unknown>): PromptVersion {
    return {
      id: r.id as string,
      scope: r.scope as PromptScope,
      targetId: r.target_id as string,
      version: r.version as number,
      content: r.content as string,
      changeSummary: typeof r.change_summary === 'string' ? r.change_summary : '',
      author: typeof r.author === 'string' ? r.author : 'master',
      restoredFromVersionId: (r.restored_from_version_id as string | null) ?? undefined,
      contentHash: r.content_hash as string,
      createdAt: r.created_at as number,
    };
  }

  private hydrateWorkflowVersion(r: Record<string, unknown>): WorkflowVersion {
    return {
      id: r.id as string,
      workflowId: r.workflow_id as string,
      version: r.version as number,
      changelog: typeof r.changelog === 'string' ? r.changelog : '',
      steps: JSON.parse((r.steps_json as string) || '[]') as WorkflowStep[],
      createdBy: typeof r.created_by === 'string' ? r.created_by : 'master',
      createdAt: r.created_at as number,
    };
  }
}
