/**
 * Where the farm's local tools live on this machine (FFmpeg folder, ArtCraft "Instalados").
 * Environment variables win; otherwise the Master's saved choice in <config>/farm-tools.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { ValidationError } from '@shared/utils';

const pathSchema = z
  .string()
  .trim()
  .max(500)
  .refine(p => p === '' || isAbsolute(p), { message: 'Use um caminho absoluto' });

export const farmToolPathsSchema = z.object({
  ffmpegDir: pathSchema.default(''),
  artcraftDir: pathSchema.default(''),
});

export type FarmToolPaths = z.infer<typeof farmToolPathsSchema>;

export class FarmToolPathsStore {
  private readonly file: string;

  constructor(configDir: string) {
    this.file = join(configDir, 'farm-tools.json');
  }

  private readSaved(): FarmToolPaths {
    if (!existsSync(this.file)) return { ffmpegDir: '', artcraftDir: '' };
    try {
      const parsed = farmToolPathsSchema.safeParse(JSON.parse(readFileSync(this.file, 'utf8')));
      return parsed.success ? parsed.data : { ffmpegDir: '', artcraftDir: '' };
    } catch {
      return { ffmpegDir: '', artcraftDir: '' };
    }
  }

  /** Effective paths: env first, then the saved file. Empty string = not configured. */
  get(): FarmToolPaths {
    const saved = this.readSaved();
    const fromEnv = (name: string): string | undefined => {
      const v = process.env[name]?.trim();
      return v ? v : undefined;
    };
    return {
      ffmpegDir: fromEnv('AI_MANSION_FFMPEG_DIR') ?? saved.ffmpegDir,
      artcraftDir: fromEnv('AI_MANSION_ARTCRAFT_DIR') ?? saved.artcraftDir,
    };
  }

  save(input: Partial<FarmToolPaths>): FarmToolPaths {
    const parsed = farmToolPathsSchema.safeParse({ ...this.readSaved(), ...input });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Caminho inválido');
    }
    for (const dir of [parsed.data.ffmpegDir, parsed.data.artcraftDir]) {
      if (dir && !existsSync(dir)) throw new ValidationError(`Pasta não encontrada: ${dir}`);
    }
    writeFileSync(this.file, JSON.stringify(parsed.data, null, 2), 'utf8');
    return this.get();
  }
}
