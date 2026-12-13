/**
 * Live probe of the farm tools on this machine (FARM-E0). Runs only with
 * AI_MANSION_LIVE_FARM_TOOLS=1; AI_MANSION_FFMPEG_DIR points at the ffmpeg folder.
 */
import { describe, expect, it } from 'vitest';
import { probeFarmTools } from '../../farm-tools/tool-probe';

const live = process.env.AI_MANSION_LIVE_FARM_TOOLS === '1';

describe.skipIf(!live)('Sonda real das ferramentas da farm', () => {
  it('detecta as ferramentas locais instaladas', async () => {
    const results = await probeFarmTools();
    for (const r of results) {
      console.log(
        `[farm-probe] ${r.toolId}: ${r.state}${r.version ? ` ${r.version}` : ''} — ${r.detail}`
      );
    }
    expect(results.find(r => r.toolId === 'farm.ffmpeg')?.state).toBe('available');
  }, 60_000);
});
