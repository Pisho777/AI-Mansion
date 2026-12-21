import type { OrganizationMonitoringSnapshot } from '@shared/types';

/** What the screens show before the organization snapshot first loads. */
export const EMPTY_ORG_SNAPSHOT: OrganizationMonitoringSnapshot = {
  departments: [],
  roles: [],
  agentProfiles: [],
  workflows: [],
  projects: [],
  handoffs: [],
  reviews: [],
  deliverables: [],
  schedules: [],
  scheduleExecutions: [],
  metrics: {
    availableProfiles: 0,
    busyProfiles: 0,
    unavailableProfiles: 0,
    pendingTasks: 0,
    runningTasks: 0,
    blockedTasks: 0,
    pendingReviews: 0,
    interruptedWorkflows: 0,
    escalatedOrFailed: 0,
  },
};
