/**
 * Workstation bridge routes — AI MANSION (WS-SYS-01)
 *
 * Authenticated loopback routes (the bridge checks the bearer token before calling these):
 *   GET  /v1/workstations                         stations + wallpaper assignments
 *   POST /v1/workstations/register                Godot registers the monitors it built
 *   GET  /v1/workstations/wallpapers              usable wallpapers (metadata only)
 *   GET  /v1/workstations/wallpapers/:id/image    cached JPEG of an image wallpaper
 *   POST /v1/workstations/capture/stop            stop every capture, forget every frame
 *   GET  /v1/workstations/:id                     one station
 *   POST /v1/workstations/:id/view                { mode: far | near | interactive }
 *   POST /v1/workstations/:id/control             { action: observe | take | release | end }
 *   GET  /v1/workstations/:id/frame[?frameId=]    newest frame bytes of THAT station only
 *
 * Image bytes travel only here, on request; WebSocket events carry metadata.
 */

import { z } from 'zod';
import type { WorkstationRegistration } from '@shared/types';
import type { WallpaperService } from './wallpaper-service';
import type { WorkstationService } from './workstation-service';

export interface WorkstationRouteContext {
  method: string;
  pathname: string;
  url: URL;
  readJson: () => Promise<unknown>;
  sendJson: (status: number, data: unknown) => void;
  sendBytes: (
    status: number,
    contentType: string,
    bytes: Buffer,
    headers?: Record<string, string>
  ) => void;
}

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9_.:-]+$/);

const registerSchema = z.object({
  stations: z
    .array(
      z.object({
        workstationId: idSchema,
        label: z.string().max(120).optional(),
        roomId: z.string().max(120).optional(),
        kind: z.enum(['office', 'mansion', 'builder']).optional(),
        aliases: z.array(idSchema).max(8).optional(),
      })
    )
    .max(400),
});

const viewSchema = z.object({ mode: z.enum(['far', 'near', 'interactive']) });
const controlSchema = z.object({ action: z.enum(['observe', 'take', 'release', 'end']) });

export function createWorkstationRoutes(
  service: WorkstationService,
  wallpapers: WallpaperService
): (ctx: WorkstationRouteContext) => Promise<boolean> {
  return async ctx => {
    const { method, pathname } = ctx;
    if (!pathname.startsWith('/v1/workstations')) return false;

    if (method === 'GET' && pathname === '/v1/workstations') {
      ctx.sendJson(200, {
        ok: true,
        stations: service.listStations(),
        assignments: wallpapers.getAssignments(),
      });
      return true;
    }
    if (method === 'POST' && pathname === '/v1/workstations/register') {
      const parsed = registerSchema.safeParse(await ctx.readJson());
      if (!parsed.success) {
        ctx.sendJson(400, {
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Lista de estações inválida.' },
        });
        return true;
      }
      const stations = service.registerStations(parsed.data.stations as WorkstationRegistration[]);
      ctx.sendJson(200, { ok: true, stations, assignments: wallpapers.getAssignments() });
      return true;
    }
    if (method === 'GET' && pathname === '/v1/workstations/wallpapers') {
      ctx.sendJson(200, {
        ok: true,
        wallpapers: wallpapers.listEntries(),
        assignments: wallpapers.getAssignments(),
      });
      return true;
    }
    const wallpaperImage = /^\/v1\/workstations\/wallpapers\/([^/]+)\/image$/.exec(pathname);
    if (method === 'GET' && wallpaperImage) {
      const id = decodeURIComponent(wallpaperImage[1] ?? '');
      const bytes = await wallpapers.readImage(id);
      if (!bytes) {
        ctx.sendJson(404, {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'Wallpaper sem imagem.' },
        });
        return true;
      }
      ctx.sendBytes(200, 'image/jpeg', bytes, { 'Cache-Control': 'private, max-age=3600' });
      return true;
    }
    if (method === 'POST' && pathname === '/v1/workstations/capture/stop') {
      service.stopAllCapture();
      ctx.sendJson(200, { ok: true, stations: service.listStations() });
      return true;
    }

    const stationRoute = /^\/v1\/workstations\/([^/]+)(?:\/(view|control|frame))?$/.exec(pathname);
    if (!stationRoute) return false;
    const stationId = decodeURIComponent(stationRoute[1] ?? '');
    const sub = stationRoute[2];
    const notFound = (): true => {
      ctx.sendJson(404, {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Estação desconhecida.' },
      });
      return true;
    };

    if (method === 'GET' && !sub) {
      const view = service.getStation(stationId);
      if (!view) return notFound();
      ctx.sendJson(200, { ok: true, station: view });
      return true;
    }
    if (method === 'POST' && sub === 'view') {
      const parsed = viewSchema.safeParse(await ctx.readJson());
      if (!parsed.success) {
        ctx.sendJson(400, {
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Modo inválido.' },
        });
        return true;
      }
      const view = await service.setDisplayMode(stationId, parsed.data.mode);
      if (!view) return notFound();
      ctx.sendJson(200, { ok: true, station: view });
      return true;
    }
    if (method === 'POST' && sub === 'control') {
      const parsed = controlSchema.safeParse(await ctx.readJson());
      if (!parsed.success) {
        ctx.sendJson(400, {
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Ação inválida.' },
        });
        return true;
      }
      const result = await service.control(stationId, parsed.data.action);
      if (!result.view && !result.ok) return notFound();
      ctx.sendJson(result.ok ? 200 : 409, {
        ok: result.ok,
        station: result.view,
        message: result.message,
      });
      return true;
    }
    if (method === 'GET' && sub === 'frame') {
      const frameId = ctx.url.searchParams.get('frameId') ?? undefined;
      const frame = service.getFrame(stationId, frameId);
      if (!frame) {
        ctx.sendJson(404, {
          ok: false,
          error: { code: 'NO_FRAME', message: 'Nenhuma imagem recente desta estação.' },
        });
        return true;
      }
      ctx.sendBytes(200, frame.meta.format === 'png' ? 'image/png' : 'image/jpeg', frame.bytes, {
        'Cache-Control': 'no-store',
        'X-Frame-Id': frame.meta.frameId,
        'X-Frame-Sequence': String(frame.meta.sequence),
        'X-Frame-Captured-At': String(frame.meta.capturedAt),
        'X-Frame-Source': frame.meta.source,
        'X-Frame-Width': String(frame.meta.width),
        'X-Frame-Height': String(frame.meta.height),
      });
      return true;
    }
    return false;
  };
}
