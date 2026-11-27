/**
 * Saved independent ornaments (CL25): named placements in
 * `{workspace}/ornaments.json`. Pure format; workspace access lives in
 * `$lib/ornaments-workspace`.
 */
import { parseOrnaments, type OrnamentPlacement } from './spec';

export interface OrnamentPreset {
  id: string;
  nameAr: string;
  placement: OrnamentPlacement;
}

export interface ParsedOrnaments {
  presets: OrnamentPreset[];
  problems: string[];
}

const ID_RE = /^[a-z][a-z0-9-]{0,60}$/;
const FILE_VERSION = 1;
export const MAX_ORNAMENT_PRESETS = 60;

export function newOrnamentPresetId(now = Date.now(), random = Math.random()): string {
  return `orn-${now.toString(36)}-${Math.floor(random * 1e6).toString(36)}`;
}

/** A placement as the canonical `ornaments:` token group (validated by spec.ts). */
export function placementLine(p: OrnamentPlacement): string {
  return `${p.id} ${p.x} ${p.y} ${p.scale} ${p.rotate} ${p.color || 'ink'} ${p.opacity} ${p.layer}`;
}

/** Validate one placement without a composition (the same ranges as a fence). */
export function validatePlacement(raw: unknown): OrnamentPlacement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  const problems: string[] = [];
  const [parsed] = parseOrnaments(
    `${r.id} ${r.x} ${r.y} ${r.scale} ${r.rotate} ${r.color || 'ink'} ${r.opacity} ${r.layer}`,
    problems,
  );
  return problems.length ? null : parsed ?? null;
}

export function ornamentFromPlacement(name: string, placement: OrnamentPlacement, id = newOrnamentPresetId()): OrnamentPreset {
  return { id, nameAr: name.trim().slice(0, 80) || 'زخرفة', placement };
}

/** Read the saved library; a broken file yields no presets, never a throw. */
export function parseOrnamentsFile(json: string | null): ParsedOrnaments {
  if (!json) return { presets: [], problems: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { presets: [], problems: ['تعذّرت قراءة ملف مكتبة الزخارف'] };
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { ornaments?: unknown }).ornaments)) {
    return { presets: [], problems: ['ملف مكتبة الزخارف غير صالح'] };
  }
  const presets: OrnamentPreset[] = [];
  for (const item of (raw as { ornaments: unknown[] }).ornaments) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID_RE.test(r.id)) continue;
    if (typeof r.nameAr !== 'string' || !r.nameAr.trim() || r.nameAr.length > 80) continue;
    const placement = validatePlacement(r.placement);
    if (!placement) continue;
    if (presets.some((p) => p.id === r.id)) continue;
    presets.push({ id: r.id, nameAr: r.nameAr.trim(), placement });
    if (presets.length >= MAX_ORNAMENT_PRESETS) break;
  }
  return { presets, problems: [] };
}

export function serializeOrnamentsFile(presets: OrnamentPreset[]): string {
  return JSON.stringify(
    {
      version: FILE_VERSION,
      ornaments: presets.slice(0, MAX_ORNAMENT_PRESETS).map((p) => ({
        id: p.id,
        nameAr: p.nameAr,
        placement: {
          id: p.placement.id,
          x: p.placement.x,
          y: p.placement.y,
          scale: p.placement.scale,
          rotate: p.placement.rotate,
          color: p.placement.color,
          opacity: p.placement.opacity,
          layer: p.placement.layer,
        },
      })),
    },
    null,
    2,
  );
}
