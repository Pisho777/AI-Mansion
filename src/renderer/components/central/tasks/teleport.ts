import type { Task } from '@shared/types';

/**
 * Double-click on a task: move the Master next to the AI doing it in the 3D world
 * (UI-SIMPLE-01). Uses the same world locate call as the conversation screen.
 */
export async function teleportToTaskAgent(
  task: Pick<Task, 'assigneeProfileId' | 'assignee'>
): Promise<{ ok: boolean; message: string }> {
  const agentId = task.assigneeProfileId ?? task.assignee;
  if (!agentId) return { ok: false, message: 'Esta tarefa ainda não tem uma IA responsável.' };
  const res = await window.aiMansion.agentChat.locateInWorld({ agentId, mode: 'teleport' });
  return { ok: res.ok, message: res.message };
}
