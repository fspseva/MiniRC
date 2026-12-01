// App configuration: minirc.config.json, which modules are active and their options.
//
// Order (later wins): defaults → minirc.config.json → environment variables.
// No file = today's behaviour (simulator, port 1228). A broken file never stops the app: it falls back to
// the defaults and reports a warning (shown in the Operator log).
//
// Core keys are checked here. Any other top-level key is a module's own section (e.g. "myExtension": {…}),
// kept as it is and read by the module that owns it.
//
// Where the file lives: MINIRC_CONFIG, otherwise minirc.config.json in the project folder.
// The desktop app points MINIRC_CONFIG at its userData folder.

import { readFile } from 'node:fs/promises';
import { SOURCES } from './sources/index.ts';

export interface AppConfig {
  /** Timing source id from src/sources/index.ts: sim, serial (Kyosho reader), easylap (EasyLAP USB)… */
  source: string;
  /** Port of the local web server (Big screen, Operator). */
  httpPort: number;
  /** Module sections, owned by the modules that read them. */
  [section: string]: unknown;
}

export const DEFAULT_CONFIG: Readonly<AppConfig> = Object.freeze({ source: 'sim', httpPort: 1228 });

type Env = Record<string, string | undefined>;

/** Builds the config from the file's text (null = no file) and the environment. Never throws. */
export function parseConfig(text: string | null, env: Env): { config: AppConfig; warnings: string[] } {
  const warnings: string[] = [];
  let file: Record<string, unknown> = {};
  if (text !== null) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) file = parsed;
      else warnings.push('minirc.config.json must be a JSON object ({ … }); using the defaults');
    } catch (e) {
      warnings.push(`minirc.config.json is not valid JSON (${(e as Error).message}); using the defaults`);
    }
  }

  const config: AppConfig = { ...DEFAULT_CONFIG, ...file };

  const source = env.SOURCE ?? config.source;
  if (typeof source === 'string' && Object.hasOwn(SOURCES, source)) config.source = source;
  else {
    warnings.push(`unknown source "${String(source)}" (use ${Object.keys(SOURCES).join(', ')}); using the simulator`);
    config.source = 'sim';
  }

  const port = env.HTTP_PORT !== undefined ? Number(env.HTTP_PORT) : config.httpPort;
  if (Number.isInteger(port) && (port as number) > 0 && (port as number) < 65536) config.httpPort = port as number;
  else {
    warnings.push(`httpPort must be a whole number between 1 and 65535; using ${DEFAULT_CONFIG.httpPort}`);
    config.httpPort = DEFAULT_CONFIG.httpPort;
  }

  return { config, warnings };
}

/** Reads the file (if it exists) and builds the config. Never throws. */
export async function loadConfig(path: string, env: Env): Promise<{ config: AppConfig; warnings: string[] }> {
  let text: string | null = null;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      const r = parseConfig(null, env);
      r.warnings.unshift(`could not read ${path} (${(e as Error).message}); using the defaults`);
      return r;
    }
  }
  return parseConfig(text, env);
}
