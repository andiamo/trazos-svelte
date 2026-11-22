import { writable } from 'svelte/store';
import {
  BUILTIN_BRUSHES,
  registerCustomBrushes
} from '$lib/andiamo2/pinceles';
import {
  compileCustomBrushClass,
  validateBrushContract
} from '$lib/andiamo2/customBrushes';

const LOCAL_BRUSHES_KEY = 'trazos_local_brushes_v1';

let localEntries = [];
let communityEntries = [];

function toDisplayEntry(proto, extra = {}) {
  return {
    id: proto.id,
    nombre: proto.nombre,
    nombreEn: proto.nombreEn || proto.nombre,
    descripcion: proto.descripcion || '',
    descripcionEn: proto.descripcionEn || proto.descripcion || '',
    teclas: proto.teclas || [],
    source: extra.source || 'builtin',
    author: extra.author || '',
    code: extra.code || ''
  };
}

export const allBrushes = writable(
  BUILTIN_BRUSHES.map((b) => toDisplayEntry(b, { source: 'builtin' }))
);
export const communityBrushesEnabled = writable(false);

function rebuildRegistry() {
  const compiledProtos = [];
  const customDisplay = [];
  const seenIds = new Set(BUILTIN_BRUSHES.map((b) => b.id));

  for (const item of communityEntries) {
    if (!item?.id || seenIds.has(item.id)) continue;
    const res = compileCustomBrushClass(item.code, {
      id: item.id,
      nombre: item.nombre,
      nombreEn: item.nombreEn || item.nombre,
      descripcion: item.descripcion,
      descripcionEn: item.descripcionEn || item.descripcion
    });
    if (res.ok) {
      seenIds.add(item.id);
      compiledProtos.push(res.proto);
      customDisplay.push(
        toDisplayEntry(res.proto, {
          source: 'community',
          author: item.author || '',
          code: item.code
        })
      );
    }
  }

  for (const item of localEntries) {
    if (!item?.id || seenIds.has(item.id)) continue;
    const res = compileCustomBrushClass(item.code, {
      id: item.id,
      nombre: item.nombre,
      descripcion: item.descripcion
    });
    if (res.ok) {
      seenIds.add(item.id);
      compiledProtos.push(res.proto);
      customDisplay.push(
        toDisplayEntry(res.proto, {
          source: 'local',
          author: item.author || '',
          code: item.code
        })
      );
    }
  }

  registerCustomBrushes(compiledProtos);
  allBrushes.set([
    ...BUILTIN_BRUSHES.map((b) => toDisplayEntry(b, { source: 'builtin' })),
    ...customDisplay
  ]);
}

function loadLocalEntries() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_BRUSHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistLocalEntries() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BRUSHES_KEY, JSON.stringify(localEntries));
  } catch {
    // Ignore quota errors
  }
}

export async function refreshCommunityBrushes() {
  if (typeof fetch === 'undefined') return;
  try {
    const response = await fetch('/api/brushes');
    if (!response.ok) return;
    const data = await response.json();
    communityBrushesEnabled.set(Boolean(data?.memoryEnabled));
    communityEntries = Array.isArray(data?.brushes) ? data.brushes : [];
    rebuildRegistry();
  } catch {
    // Ignore transient network errors
  }
}

export async function initBrushes() {
  localEntries = loadLocalEntries();
  rebuildRegistry();
  await refreshCommunityBrushes();
}

export function saveLocalBrush({ id = '', nombre, descripcion, author = '', code }) {
  const cleanName = String(nombre || '').trim().slice(0, 24);
  const cleanDesc = String(descripcion || '').trim().slice(0, 120);
  if (!cleanName) {
    return { ok: false, error: 'Ingresá un nombre para el pincel.', checks: [] };
  }

  const slugBase = cleanName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'pincel';

  const brushId = id && id.startsWith('local-')
    ? id
    : `local-${slugBase}-${Date.now().toString(36)}`;

  const validation = validateBrushContract(code, {
    id: brushId,
    nombre: cleanName,
    descripcion: cleanDesc
  });

  if (!validation.ok) {
    return validation;
  }

  const entry = {
    id: brushId,
    nombre: cleanName,
    descripcion: cleanDesc,
    author: String(author || '').trim().slice(0, 40),
    code
  };

  const existingIdx = localEntries.findIndex((item) => item.id === brushId);
  if (existingIdx >= 0) {
    localEntries[existingIdx] = entry;
  } else {
    localEntries = [...localEntries, entry];
  }

  persistLocalEntries();
  rebuildRegistry();

  return {
    ok: true,
    brush: entry,
    checks: validation.checks
  };
}

export function deleteLocalBrush(brushId) {
  localEntries = localEntries.filter((item) => item.id !== brushId);
  persistLocalEntries();
  rebuildRegistry();
}

export async function submitCommunityBrush({ nombre, descripcion, author = '', code }) {
  const cleanName = String(nombre || '').trim().slice(0, 24);
  const cleanDesc = String(descripcion || '').trim().slice(0, 120);
  if (!cleanName || !cleanDesc) {
    return { ok: false, error: 'Completá nombre y descripción antes de enviar.' };
  }

  const validation = validateBrushContract(code, {
    id: 'preview-submit',
    nombre: cleanName,
    descripcion: cleanDesc
  });
  if (!validation.ok) {
    return { ok: false, error: validation.error, checks: validation.checks };
  }

  const response = await fetch('/api/brushes/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nombre: cleanName,
      descripcion: cleanDesc,
      author: String(author || '').trim().slice(0, 40),
      code
    })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      error: payload?.error || 'No se pudo enviar el pincel.',
      checks: validation.checks
    };
  }

  return {
    ok: true,
    brush: payload?.brush || null,
    checks: validation.checks
  };
}
