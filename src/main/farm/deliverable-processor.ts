/**
 * Farm deliverable processor (FARM-E): turns a tool request in a channel agent's answer into a
 * real tool run and the matching package contract.
 *
 * Rules: only channel tasks; the request must be one the agent's tools allow (role/agent tools ∩
 * channel grants, default deny); files stay inside the channel workspace (FarmMediaService).
 */
import {
  parseFarmToolRequest,
  type EditRequest,
  type FarmToolRequestContractId,
  type ImageRequest,
  type NarrationRequest,
  type ThumbnailRequest,
} from '@shared/schemas';
import type { ChannelService } from '../channels/channel-service';
import type { DeliverableProcessor } from '../orchestration/orchestrator-engine';
import type { FarmMediaService } from './media-service';

/** Tool that a request needs, per contract. */
export const TOOL_FOR_REQUEST: Record<FarmToolRequestContractId, string> = {
  'narration_request.v1': 'farm.tts.sapi',
  'edit_request.v1': 'farm.edit.filmcraft',
  'thumbnail_request.v1': 'farm.image.pillow',
  'image_request.v1': 'farm.image.nanobanana.web',
};

export function createFarmDeliverableProcessor(deps: {
  channels: ChannelService;
  media: FarmMediaService;
}): DeliverableProcessor {
  return async ({ task, output, signal }) => {
    if (!task.channelId) return null;
    const parsed = parseFarmToolRequest(output);
    if (!parsed.found) return null;
    if (!parsed.ok) {
      return { status: 'failed', notes: `Pedido ${parsed.contract} inválido: ${parsed.error}` };
    }
    const toolId = TOOL_FOR_REQUEST[parsed.contract];
    const allowed = task.assigneeProfileId
      ? deps.channels.resolveAgentFarmTools(task.channelId, task.assigneeProfileId)
      : [];
    if (!allowed.includes(toolId)) {
      return {
        status: 'failed',
        notes: `O agente não tem a ferramenta ${toolId} neste canal (cargo/agente × canal).`,
      };
    }

    let pkg: unknown;
    switch (parsed.contract) {
      case 'narration_request.v1':
        pkg = await deps.media.synthesizeNarration(
          task.channelId,
          parsed.value as NarrationRequest,
          signal
        );
        break;
      case 'edit_request.v1':
        pkg = await deps.media.renderEdit(task.channelId, parsed.value as EditRequest, signal);
        break;
      case 'image_request.v1':
        pkg = await deps.media.generateImages(task.channelId, parsed.value as ImageRequest, signal);
        break;
      case 'thumbnail_request.v1':
        pkg = await deps.media.composeThumbnail(
          task.channelId,
          parsed.value as ThumbnailRequest,
          signal
        );
        break;
    }
    return {
      status: 'passed',
      notes: `${toolId} executada; pacote gerado a partir do arquivo real.`,
      appendOutput: `Pacote produzido pela ferramenta ${toolId}:\n\`\`\`json\n${JSON.stringify(pkg, null, 2)}\n\`\`\``,
    };
  };
}
