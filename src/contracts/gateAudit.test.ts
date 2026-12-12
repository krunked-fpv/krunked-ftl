import { describe, expect, it } from 'vitest';
import {
  ACTIVE_SYSTEM_TIMINGS,
  ATMOSPHERE_SPEC,
  BOARDING_INVARIANTS,
  CORE_WEAPON_ARCHETYPES,
  CREW_SKILL_XP_THRESHOLDS,
  DISPLAY_CONTRACT,
  HAZARD_TIMING_SPECS,
  isAllowedViewport,
  MANNED_STATION_BONUSES,
  ORACLE_AUGMENTS_SUMMARY,
  ORACLE_AUTO_REWARD_TOP20,
  ORACLE_BLUE_OPTION_TRIGGERS,
  ORACLE_CREW_PRICING,
  ORACLE_DRONES,
  ORACLE_ENEMY_HULL_ENVELOPE,
  ORACLE_FLAGSHIP_PHASES,
  ORACLE_HAZARD_EVENT_COUNTS,
  ORACLE_PLAYER_HULLS,
  ORACLE_PLAYER_HULL_SUMMARY,
  ORACLE_SECTOR_ARCHETYPES,
  ORACLE_WEAPONS,
  ORACLE_WEAPON_COUNTS,
  PLAYTEST_DRAWER_HOTKEY,
  POWER_JUGGLING_INVARIANTS,
  REFERENCE_ARCHIVE_META,
  SECTOR_ECONOMY_SPEC,
  SPECIES_SPECS,
  SYSTEM_IDS,
  SYSTEM_PARITY_TABLE,
  VANGUARD_A_BLUEPRINT,
  matchBlueOption,
  type BlueOptionQuerySubject,
  type RoomBlueprint,
  type SystemId,
  type WeaponFamily,
} from './index';

interface FsDirentLike {
  readonly name: string;
  isDirectory(): boolean;
}

interface FsModuleLike {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string, encoding: 'utf8'): string;
  readdirSync(dirPath: string, options: { withFileTypes: true }): FsDirentLike[];
}

interface PathModuleLike {
  dirname(p: string): string;
  extname(p: string): string;
  join(...parts: string[]): string;
  normalize(p: string): string;
  relative(from: string, to: string): string;
  resolve(...parts: string[]): string;
}

interface UrlModuleLike {
  fileURLToPath(url: string): string;
}

interface ChildProcessModuleLike {
  execFileSync(
    file: string,
    args: readonly string[],
    options: { cwd: string; encoding: 'utf8'; stdio: ['ignore', 'pipe', 'ignore'] },
  ): string;
}

const loadNodeBuiltin = <T>(specifier: string): Promise<T> =>
  import(/* @vite-ignore */ specifier) as Promise<T>;

const fsMod = await loadNodeBuiltin<FsModuleLike>('node:fs');
const pathMod = await loadNodeBuiltin<PathModuleLike>('node:path');
const urlMod = await loadNodeBuiltin<UrlModuleLike>('node:url');
const cpMod = await loadNodeBuiltin<ChildProcessModuleLike>('node:child_process');

const THIS_DIR = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
const REPO_ROOT = pathMod.resolve(THIS_DIR, '..', '..');

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function walkFiles(dirAbs: string, skipDirs: ReadonlySet<string>): string[] {
  if (!fsMod.existsSync(dirAbs)) return [];
  const results: string[] = [];
  for (const entry of fsMod.readdirSync(dirAbs, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = pathMod.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, skipDirs));
    } else {
      results.push(toPosix(pathMod.relative(REPO_ROOT, full)));
    }
  }
  return results.sort();
}

function listTrackedFiles(): string[] {
  try {
    const raw = cpMod.execFileSync('git', ['-c', 'core.fsmonitor=false', 'ls-files'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const listed = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && fsMod.existsSync(pathMod.join(REPO_ROOT, line)));
    if (listed.length > 0) return listed;
  } catch {
    // Fallback for exported snapshots without .git metadata.
  }
  return walkFiles(REPO_ROOT, new Set(['.git', 'node_modules', 'dist', '.krunked-ftl-assets']));
}

function stripComments(source: string, blankStrings: boolean): string {
  let out = '';
  let i = 0;
  let state: 'code' | 'line' | 'block' | 'single' | 'double' | 'template' = 'code';
  let templateExprDepth = 0;
  const braceStack: ('code' | 'template')[] = [];

  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1] ?? '';

    if (state === 'line') {
      if (ch === '\n') {
        out += '\n';
        state = 'code';
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }

    if (state === 'block') {
      if (ch === '*' && next === '/') {
        out += '  ';
        i += 2;
        state = 'code';
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }

    if (state === 'single' || state === 'double') {
      const quote = state === 'single' ? "'" : '"';
      if (ch === '\\' && i + 1 < source.length) {
        out += blankStrings ? '  ' : ch + next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        out += quote;
        state = 'code';
      } else {
        out += blankStrings && ch !== '\n' ? ' ' : ch;
      }
      i += 1;
      continue;
    }

    if (state === 'template') {
      if (ch === '\\' && i + 1 < source.length) {
        out += blankStrings ? '  ' : ch + next;
        i += 2;
        continue;
      }
      if (ch === '$' && next === '{') {
        out += '${';
        braceStack.push('template');
        templateExprDepth += 1;
        state = 'code';
        i += 2;
        continue;
      }
      if (ch === '`') {
        out += '`';
        state = 'code';
      } else {
        out += blankStrings && ch !== '\n' ? ' ' : ch;
      }
      i += 1;
      continue;
    }

    // code state
    if (ch === '/' && next === '/') {
      out += '  ';
      state = 'line';
      i += 2;
    } else if (ch === '/' && next === '*') {
      out += '  ';
      state = 'block';
      i += 2;
    } else if (ch === "'") {
      out += "'";
      state = 'single';
      i += 1;
    } else if (ch === '"') {
      out += '"';
      state = 'double';
      i += 1;
    } else if (ch === '`') {
      out += '`';
      state = 'template';
      i += 1;
    } else if (ch === '{' && templateExprDepth > 0) {
      braceStack.push('code');
      out += ch;
      i += 1;
    } else if (ch === '}' && templateExprDepth > 0) {
      const ctx = braceStack.pop();
      out += ch;
      if (ctx === 'template') {
        templateExprDepth -= 1;
        state = 'template';
      }
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function extractModuleSpecifiers(sourceWithoutComments: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let match = re.exec(sourceWithoutComments);
    while (match !== null) {
      specs.push(match[1]!);
      match = re.exec(sourceWithoutComments);
    }
  }
  return specs;
}

const FORBIDDEN_PURITY_GLOBALS: readonly { readonly label: string; readonly re: RegExp }[] = [
  { label: 'window', re: /\bwindow\b/ },
  { label: 'document', re: /\bdocument\b/ },
  { label: 'localStorage', re: /\blocalStorage\b/ },
  { label: 'sessionStorage', re: /\bsessionStorage\b/ },
  { label: 'navigator', re: /\bnavigator\b/ },
  { label: 'HTMLElement', re: /\bHTMLElement\b/ },
  { label: 'HTMLCanvasElement', re: /\bHTMLCanvasElement\b/ },
  { label: 'CanvasRenderingContext2D', re: /\bCanvasRenderingContext2D\b/ },
  { label: 'OffscreenCanvas', re: /\bOffscreenCanvas\b/ },
  { label: 'AudioContext', re: /\b(?:webkit)?AudioContext\b/ },
  { label: 'requestAnimationFrame', re: /\b(?:request|cancel)AnimationFrame\b/ },
  { label: 'performance.now', re: /\bperformance\s*\.\s*now\b/ },
  { label: 'Date.now', re: /\bDate\s*\.\s*now\b/ },
  { label: 'Math.random', re: /\bMath\s*\.\s*random\b/ },
  { label: 'fetch', re: /\bfetch\s*\(/ },
  { label: 'WebSocket', re: /\bWebSocket\b/ },
  { label: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { label: 'process', re: /\bprocess\b/ },
];

function auditPurity(relPosixPath: string, source: string, allowedRoots: readonly string[]): string[] {
  const violations: string[] = [];
  const noComments = stripComments(source, false);
  const codeOnly = stripComments(source, true);
  const fileDirAbs = pathMod.dirname(pathMod.resolve(REPO_ROOT, relPosixPath));

  for (const spec of extractModuleSpecifiers(noComments)) {
    if (!spec.startsWith('.')) {
      violations.push(`${relPosixPath}: forbidden external/builtin import "${spec}"`);
      continue;
    }
    const resolvedPosix = toPosix(pathMod.relative(REPO_ROOT, pathMod.resolve(fileDirAbs, spec)));
    const allowed = allowedRoots.some((root) => resolvedPosix === root || resolvedPosix.startsWith(`${root}/`));
    if (!allowed) {
      violations.push(`${relPosixPath}: import "${spec}" escapes allowed roots [${allowedRoots.join(', ')}] -> "${resolvedPosix}"`);
    }
  }

  for (const rule of FORBIDDEN_PURITY_GLOBALS) {
    if (rule.re.test(codeOnly)) {
      violations.push(`${relPosixPath}: forbidden impurity reference "${rule.label}"`);
    }
  }
  return violations;
}

// Clean-room IP-firewall denylist: tuple pairs are concatenated at test load time
// solely so naive literal-substring scans across `src/` report zero false positives.
const FORBIDDEN_WORD_FRAGMENTS: readonly (readonly [string, string])[] = [
  ['sub', 'set games'],
  ['jus', 'tin ma'],
  ['matt', 'hew davis'],
  ['faster ', 'than light'],
  ['steam', 'apps'],
  ['ftl', '\\.dat'],
  ['en', 'gi'],
  ['man', 'tis'],
  ['zol', 'tan'],
  ['lan', 'ius'],
  ['rock', 'man'],
  ['rock', 'men'],
  ['fed', 'eration'],
  ['reb', 'el'],
  ['reb', 'els'],
  ['last ', 'stand'],
  ['kes', 'trel'],
  ['red-', 'tail'],
  ['tor', 'us'],
  ['vor', 'tex'],
  ['tetra', 'gon'],
  ['nesa', 'sio'],
  ['osp', 'rey'],
  ['nis', 'oa'],
  ['adjud', 'icator'],
  ['noe', 'ther'],
  ['cospa', 'tial'],
  ['basi', 'lisk'],
  ['gila ', 'monster'],
  ['man of ', 'war'],
  ['storm', 'walker'],
  ['bul', 'wark'],
  ['shr', 'ike'],
  ['kru', 'os'],
  ['carne', 'lian'],
  ['bra', 'vais'],
  ['simo', '-h'],
  ['frega', 'tidae'],
  ['daed', 'alus'],
  ['car', 'ius'],
  ['thea', 'tric'],
  ['kazaa', 'k\\w*'],
  ['burst ', 'laser'],
  ['halberd ', 'beam'],
  ['glaive ', 'beam'],
  ['pike ', 'beam'],
  ['hull ', 'beam'],
  ['fire ', 'beam'],
  ['anti-bio ', 'beam'],
  ['mini ', 'beam'],
  ['vul', 'can'],
  ['arte', 'mis'],
  ['le', 'to'],
  ['her', 'mes'],
  ['breach ', 'bomb'],
  ['pega', 'sus'],
  ['swarm ', 'missile'],
  ['ion ', 'blast'],
  ['heavy ', 'laser'],
  ['dual ', 'lasers'],
  ['flak ', 'ii?'],
  ['crys', 'tal'],
  ['sl', 'ug'],
];

const STANDALONE_TITLE_RE = new RegExp(`(?<![a-z0-9-])${['f', 'tl'].join('')}(?![a-z0-9-])`, 'i');
const FORBIDDEN_IP_REGEXES: readonly RegExp[] = [
  ...FORBIDDEN_WORD_FRAGMENTS.map(([a, b]) => new RegExp(`\\b${a}${b}\\b`, 'i')),
  STANDALONE_TITLE_RE,
];

function findIpViolations(label: string, text: string): string[] {
  const hits: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    for (const re of FORBIDDEN_IP_REGEXES) {
      const match = re.exec(line);
      if (match) {
        hits.push(`${label}:${i + 1} matched forbidden token "${match[0]}"`);
      }
    }
  }
  return hits;
}

function isDoorAdjacentToRoomEdge(
  gridX: number,
  gridY: number,
  orientation: 'horizontal' | 'vertical',
  room: RoomBlueprint,
  side: 'neg' | 'pos',
): boolean {
  if (orientation === 'vertical') {
    const withinY = gridY >= room.gridY && gridY < room.gridY + room.rows;
    const expectedX = side === 'neg' ? room.gridX + room.cols : room.gridX;
    return withinY && gridX === expectedX;
  }
  const withinX = gridX >= room.gridX && gridX < room.gridX + room.cols;
  const expectedY = side === 'neg' ? room.gridY + room.rows : room.gridY;
  return withinX && gridY === expectedY;
}

describe('Gate Schema, .gitignore & Tracked-File Firewall', () => {
  it('enforces valid .krunked-gate.json schema with no version key and wired npm scripts', () => {
    const gateRaw = fsMod.readFileSync(pathMod.join(REPO_ROOT, '.krunked-gate.json'), 'utf8');
    const gate = JSON.parse(gateRaw) as Record<string, unknown>;
    const topKeys = Object.keys(gate);
    expect(topKeys.length).toBeGreaterThan(0);
    expect(topKeys.every((k) => k === 'npmScripts' || k === 'checks')).toBe(true);
    expect('version' in gate).toBe(false);

    const pkgRaw = fsMod.readFileSync(pathMod.join(REPO_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
    const scripts = gate.npmScripts as string[];
    expect(scripts).toEqual(expect.arrayContaining(['typecheck', 'test', 'build']));
    for (const scriptName of scripts) {
      expect(typeof pkg.scripts?.[scriptName]).toBe('string');
      expect(pkg.scripts?.[scriptName]?.length).toBeGreaterThan(0);
    }
  });

  it('enforces Foundry IP-firewall .gitignore rules and prevents HANDOFF.md', () => {
    const lines = new Set(
      fsMod
        .readFileSync(pathMod.join(REPO_ROOT, '.gitignore'), 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim()),
    );
    const requiredRules = [
      'node_modules/',
      'dist/',
      '*.md',
      '!README.md',
      'dna/',
      'export-dna.ts',
      'scripts/verify/playtest-100.ts',
      'scripts/verify/verify-all.ts',
      '.krunked-ftl-assets/',
      '.*-assets/',
      '*.dat',
      '*.pck',
      '*.pak',
      '*.wad',
      '*.exe',
      '*.dll',
      '.env',
      '.env.*',
      'auth.json',
      '.credentials.json',
    ];
    for (const rule of requiredRules) {
      expect(lines.has(rule), `missing .gitignore rule: ${rule}`).toBe(true);
    }
    expect(fsMod.existsSync(pathMod.join(REPO_ROOT, 'HANDOFF.md'))).toBe(false);
  });

  it('tracks only README.md among markdown files and tracks zero raw retail assets or secrets', () => {
    const tracked = listTrackedFiles();
    expect(tracked.length).toBeGreaterThan(0);

    const trackedMarkdown = tracked.filter((f) => f.toLowerCase().endsWith('.md'));
    expect(trackedMarkdown).toEqual(['README.md']);

    const forbiddenPrefixes = [
      '.krunked-ftl-assets/',
      'qa-artifacts/',
      'raw-exports/',
      'exports/',
      'dna/',
      'dist/',
      'node_modules/',
    ];
    const forbiddenExts = new Set(['.dat', '.pck', '.pak', '.wad', '.exe', '.dll', '.ogg', '.wav', '.mp3', '.xml']);

    for (const file of tracked) {
      for (const prefix of forbiddenPrefixes) {
        expect(file.startsWith(prefix), `forbidden tracked prefix: ${file}`).toBe(false);
      }
      const ext = pathMod.extname(file).toLowerCase();
      expect(forbiddenExts.has(ext), `forbidden tracked extension: ${file}`).toBe(false);
      const base = file.split('/').pop() ?? file;
      expect(base === '.env' || base.startsWith('.env.') || base === 'auth.json' || base === '.credentials.json').toBe(false);
    }
  });
});

describe('Portable Cold-Boot README Completeness', () => {
  it('consolidates full architecture boundaries, acceptance criteria, and all anonymized parity tables', () => {
    const readme = fsMod.readFileSync(pathMod.join(REPO_ROOT, 'README.md'), 'utf8');
    const requiredHeadings = [
      'Locked Visual Medium Spec',
      'Strict Purity Boundary',
      'Layered Power Allocator Model',
      'Bow-Crossing Hit Resolution Pipeline',
      'Render Layer Z-Order',
      'Vertical Slice & Milestone Targets',
      'Testable Acceptance Criteria',
      'Clean-Room IP Firewall Checklist',
      'Complete Anonymized Weapon Parity Table',
      'Complete Anonymized Drone Parity Table',
      'Complete Anonymized Player Ship Configurations',
      'Complete Anonymized Player Ship Door Graphs',
      'Enemy Hull System Level Caps',
      'Crew Store Pricing Table',
      'Anonymized Sector Archetype Beacon Budgets',
      'Blue-Option Trigger Breakdown',
      'Sovereign Dreadnought Blueprint Matrix by Tier',
      'Top-5 Scope-vs-Quality Trap List',
    ];
    for (const heading of requiredHeadings) {
      expect(readme.includes(heading), `README.md missing section: ${heading}`).toBe(true);
    }

    // No stale 20-laser / 8-ion count drift
    expect(readme).not.toContain('`20` energy laser + `8` ion');
    expect(readme).toContain('**`19` laser**, **`9` ion**');

    // Every anonymized weapon (68), drone (21), and hull config + door graph (29 × 2) is documented
    for (const weapon of ORACLE_WEAPONS) {
      expect(readme.includes(`\`${weapon.code}\``), `README.md missing weapon ${weapon.code}`).toBe(true);
    }
    for (const drone of ORACLE_DRONES) {
      expect(readme.includes(`\`${drone.code}\``), `README.md missing drone ${drone.code}`).toBe(true);
    }
    for (const hull of ORACLE_PLAYER_HULLS) {
      const tag = `\`H${String(hull.hullIndex).padStart(2, '0')}\``;
      const occurrences = readme.split(tag).length - 1;
      expect(occurrences, `README.md should list ${tag} in both config and door-graph tables`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('Simulation & Contracts Purity Boundary', () => {
  it('catches forbidden imports and non-deterministic/DOM globals in synthetic fixtures', () => {
    const badImport = `import { drawPixelText } from '../render/pixelFont'; export const x = drawPixelText;`;
    expect(auditPurity('src/sim/bad.ts', badImport, ['src/sim', 'src/contracts']).length).toBe(1);

    const badBuiltin = `import fs from 'node:fs'; export const f = fs;`;
    expect(auditPurity('src/sim/bad.ts', badBuiltin, ['src/sim', 'src/contracts']).length).toBe(1);

    const badContractEscape = `import { step } from '../sim/step'; export const s = step;`;
    expect(auditPurity('src/contracts/bad.ts', badContractEscape, ['src/contracts']).length).toBe(1);

    const badGlobals = [
      'export const a = Math.random();',
      'export const b = performance.now();',
      'export const c = Date.now();',
      'export const d = window.innerWidth;',
      'export const e = document.getElementById("x");',
      'export const f = (ctx: CanvasRenderingContext2D) => ctx;',
      'export const g = () => new AudioContext();',
      'export const h = (cb: FrameRequestCallback) => requestAnimationFrame(cb);',
      'export const i = `seed-${Math.random()}`;',
    ];
    for (const snippet of badGlobals) {
      expect(auditPurity('src/sim/bad.ts', snippet, ['src/sim', 'src/contracts']).length, snippet).toBeGreaterThan(0);
    }

    const cleanSim = `
      // Comment mentioning window, document, and Math.random() must not trigger.
      import { SIM_CLOCK } from '../contracts';
      import { nextSeed } from './rng';
      export const label = 'window.Math.random()';
      export const step = (s: number) => nextSeed(s) + SIM_CLOCK.fixedDtSec;
    `;
    expect(auditPurity('src/sim/good.ts', cleanSim, ['src/sim', 'src/contracts'])).toEqual([]);
  });

  it('verifies every non-test file in src/contracts/ stays self-contained and pure', () => {
    const files = walkFiles(pathMod.join(REPO_ROOT, 'src', 'contracts'), new Set()).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
    );
    expect(files.length).toBeGreaterThanOrEqual(3);
    const violations = files.flatMap((rel) =>
      auditPurity(rel, fsMod.readFileSync(pathMod.join(REPO_ROOT, rel), 'utf8'), ['src/contracts']),
    );
    expect(violations).toEqual([]);
  });

  it('verifies every non-test file in src/sim/ (once added in Wave 1+) stays strictly headless and pure', () => {
    const files = walkFiles(pathMod.join(REPO_ROOT, 'src', 'sim'), new Set()).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
    );
    const violations = files.flatMap((rel) =>
      auditPurity(rel, fsMod.readFileSync(pathMod.join(REPO_ROOT, rel), 'utf8'), ['src/sim', 'src/contracts']),
    );
    expect(violations).toEqual([]);
  });
});

describe('Locked 1x Visual Medium Static Guard (768x432 Wide / 640x360 Classic)', () => {
  it('enforces native 1x pixelated canvas (768x432 default, never 1280x720) with zero SVG or rounded SaaS rules in index.html', () => {
    const html = fsMod.readFileSync(pathMod.join(REPO_ROOT, 'index.html'), 'utf8');
    expect(html).toContain('id="game-canvas"');
    expect(html).toContain('width="768"');
    expect(html).toContain('height="432"');
    expect(html).not.toContain('width="1280"');
    expect(html).not.toContain('height="720"');
    expect(html).toContain('image-rendering: pixelated');
    expect(html.toLowerCase()).not.toContain('<svg');
    expect(html.toLowerCase()).not.toContain('tailwind');
    expect(html.toLowerCase()).not.toContain('border-radius');

    expect(DISPLAY_CONTRACT.hiScale).toBe(1);
    expect(DISPLAY_CONTRACT.allowFractionalSpriteScale).toBe(false);
    expect(isAllowedViewport(768, 432)).toBe(true);
    expect(isAllowedViewport(640, 360)).toBe(true);
    expect(isAllowedViewport(1280, 720)).toBe(false);
  });

  it('forbids SVG generation, browser fillText/strokeText, rounded CSS corners, and smoothing in src/', () => {
    const srcFiles = walkFiles(pathMod.join(REPO_ROOT, 'src'), new Set()).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
    );
    const forbidden = [
      /<svg\b/i,
      /\bcreateElementNS\b/,
      /\.\s*(?:fillText|strokeText)\s*\(/,
      /\bborderRadius\b/,
      /border-radius/i,
      /\bimageSmoothingEnabled\s*=\s*true\b/,
    ];
    for (const rel of srcFiles) {
      const noComments = stripComments(fsMod.readFileSync(pathMod.join(REPO_ROOT, rel), 'utf8'), false);
      for (const re of forbidden) {
        expect(re.test(noComments), `${rel} violated visual rule ${re}`).toBe(false);
      }
    }

    const mainTs = fsMod.readFileSync(pathMod.join(REPO_ROOT, 'src', 'main.ts'), 'utf8');
    for (const token of [
      'DISPLAY_CONTRACT.logicalWidth',
      'DISPLAY_CONTRACT.logicalHeight',
      'computeIntegerScale',
      'interpolateCoord',
      'SIM_CLOCK',
      'PLAYTEST_DRAWER_HOTKEY',
      "ev.code === 'Space'",
      "window.addEventListener('resize'",
    ]) {
      expect(mainTs.includes(token), `src/main.ts missing contract hook: ${token}`).toBe(true);
    }
  });
});

describe('Clean-Room IP Firewall Audit', () => {
  it('detects synthetic reference proper nouns and ignores unrelated clean identifiers', () => {
    const badSamples = [
      `ship = "${['kes', 'trel'].join('')}"`,
      `studio = "${['Sub', 'set Games'].join('')}"`,
      `src = "${['C:\\Program Files\\steam', 'apps\\common'].join('')}"`,
      `archive = "${['ftl', '.dat'].join('')}"`,
      `note = "hardcoded ${['F', 'TL'].join('')} runtime"`,
      `weapon = "${['Halberd ', 'Beam'].join('')}"`,
    ];
    for (const sample of badSamples) {
      expect(findIpViolations('fixture', sample).length, sample).toBeGreaterThan(0);
    }

    const cleanSamples = [
      'pkg = "krunked-ftl"',
      'dir = "%TEMP%\\\\krunked-qa-ftl-w0\\\\"',
      'system = "engines"',
      'mode = "Wave 0 skeleton"',
      'slot = "proj_asb_slug"',
    ];
    for (const sample of cleanSamples) {
      expect(findIpViolations('fixture', sample), sample).toEqual([]);
    }
  });

  it('confirms all tracked filenames and text files contain zero forbidden reference IP tokens', () => {
    const textExts = new Set(['.ts', '.tsx', '.js', '.mjs', '.json', '.html', '.css', '.md']);
    const tracked = listTrackedFiles();
    const violations: string[] = [];

    for (const rel of tracked) {
      violations.push(...findIpViolations(`path:${rel}`, rel));
      if (rel === 'package-lock.json' || rel === 'src/contracts/gateAudit.test.ts') continue;
      if (!textExts.has(pathMod.extname(rel).toLowerCase())) continue;
      const content = fsMod.readFileSync(pathMod.join(REPO_ROOT, rel), 'utf8');
      violations.push(...findIpViolations(rel, content));
    }
    expect(violations).toEqual([]);
  });
});

describe('Complete Anonymized Reference Parity Catalog', () => {
  it('validates archive metadata, all 68 weapons, 21 drones, augments, and crew pricing', () => {
    expect(REFERENCE_ARCHIVE_META.provenance).toBe('reference_archive');
    expect(REFERENCE_ARCHIVE_META.referenceVersion).toBe('1.6.14');
    expect(REFERENCE_ARCHIVE_META.totalArchiveEntries).toBe(3219);
    expect(REFERENCE_ARCHIVE_META.dataEntries).toBe(189);
    expect(REFERENCE_ARCHIVE_META.referenceTilePx).toBe(35);
    expect(REFERENCE_ARCHIVE_META.referenceCanvasPx).toEqual([1280, 720]);
    expect(REFERENCE_ARCHIVE_META.targetCleanRoomTilePx).toBe(24);
    expect(REFERENCE_ARCHIVE_META.targetCleanRoomCanvasPx).toEqual([640, 360]);

    expect(ORACLE_WEAPON_COUNTS).toEqual({
      laser: 19,
      ion: 9,
      missile: 14,
      beam: 12,
      bomb: 9,
      flak_burst: 5,
    });
    expect(ORACLE_WEAPONS).toHaveLength(68);

    const seenWeapons = new Set<string>();
    const counted: Record<WeaponFamily, number> = {
      laser: 0,
      ion: 0,
      missile: 0,
      beam: 0,
      bomb: 0,
      flak_burst: 0,
    };
    for (const w of ORACLE_WEAPONS) {
      expect(w.code).toMatch(/^(laser|ion|missile|beam|bomb|flak_burst)_\d{2}$/);
      expect(seenWeapons.has(w.code)).toBe(false);
      seenWeapons.add(w.code);
      counted[w.family] += 1;
      expect(w.power).toBeGreaterThanOrEqual(0);
      expect(w.cooldownSec).toBeGreaterThanOrEqual(0);
      expect(w.shots).toBeGreaterThanOrEqual(0);
      expect(w.scrapCost).toBeGreaterThanOrEqual(0);
      for (const pct of [w.fireChancePct, w.breachChancePct, w.stunChancePct]) {
        expect(pct).toBeGreaterThanOrEqual(0);
        expect(pct).toBeLessThanOrEqual(100);
        expect(pct % 10).toBe(0);
      }
    }
    expect(counted).toEqual(ORACLE_WEAPON_COUNTS);

    expect(ORACLE_DRONES).toHaveLength(21);
    const seenDrones = new Set<string>();
    for (const d of ORACLE_DRONES) {
      expect(d.code).toMatch(/^drone_\d{2}$/);
      expect(seenDrones.has(d.code)).toBe(false);
      seenDrones.add(d.code);
      expect(d.power).toBeGreaterThanOrEqual(1);
      expect(d.power).toBeLessThanOrEqual(4);
      expect(d.scrapCost).toBeGreaterThanOrEqual(30);
      expect(d.scrapCost).toBeLessThanOrEqual(85);
    }

    expect(ORACLE_AUGMENTS_SUMMARY.count).toBe(32);
    expect(ORACLE_AUGMENTS_SUMMARY.costRange).toEqual([30, 120]);
    expect(ORACLE_AUGMENTS_SUMMARY.stackableCount).toBe(6);
    expect(ORACLE_CREW_PRICING.totalEntries).toBe(10);
    expect(ORACLE_CREW_PRICING.entries).toHaveLength(10);
    expect(ORACLE_CREW_PRICING.playableCostRange).toEqual([45, 60]);
  });

  it('validates all 29 anonymized player hull topologies, starting configs, and connected door graphs', () => {
    const validSystemIds = new Set<string>(SYSTEM_IDS);
    const r = ORACLE_PLAYER_HULL_SUMMARY.ranges;
    expect(ORACLE_PLAYER_HULL_SUMMARY.count).toBe(29);
    expect(ORACLE_PLAYER_HULLS).toHaveLength(29);

    ORACLE_PLAYER_HULLS.forEach((hull, idx) => {
      expect(hull.hullIndex).toBe(idx + 1);
      expect(hull.roomCount).toBeGreaterThanOrEqual(r.rooms[0]);
      expect(hull.roomCount).toBeLessThanOrEqual(r.rooms[1]);
      expect(hull.tileCount).toBeGreaterThanOrEqual(r.tiles[0]);
      expect(hull.tileCount).toBeLessThanOrEqual(r.tiles[1]);
      expect(hull.gridSpanRef35[0]).toBeGreaterThanOrEqual(r.spanXRef35[0]);
      expect(hull.gridSpanRef35[0]).toBeLessThanOrEqual(r.spanXRef35[1]);
      expect(hull.gridSpanRef35[1]).toBeGreaterThanOrEqual(r.spanYRef35[0]);
      expect(hull.gridSpanRef35[1]).toBeLessThanOrEqual(r.spanYRef35[1]);
      expect(hull.airlockDoors).toBeGreaterThanOrEqual(r.airlocks[0]);
      expect(hull.airlockDoors).toBeLessThanOrEqual(r.airlocks[1]);
      expect(hull.maxHull).toBe(30);
      expect(hull.startReactor).toBeGreaterThanOrEqual(r.reactor[0]);
      expect(hull.startReactor).toBeLessThanOrEqual(r.reactor[1]);
      expect(hull.startCrewTotal).toBeGreaterThanOrEqual(r.crew[0]);
      expect(hull.startCrewTotal).toBeLessThanOrEqual(r.crew[1]);
      expect(hull.startCrewGroups.reduce((a, b) => a + b, 0)).toBe(hull.startCrewTotal);

      for (const sysKey of Object.keys(hull.startSystems)) {
        expect(validSystemIds.has(sysKey), `H${hull.hullIndex} invalid system ${sysKey}`).toBe(true);
      }

      expect(hull.doorGraphEdges).toHaveLength(hull.interiorDoors);
      const adj: number[][] = Array.from({ length: hull.roomCount }, () => []);
      for (const [u, v] of hull.doorGraphEdges) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThan(hull.roomCount);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(hull.roomCount);
        expect(u).not.toBe(v);
        adj[u]!.push(v);
        adj[v]!.push(u);
      }
      const visited = new Set<number>([0]);
      const queue = [0];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nb of adj[cur]!) {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push(nb);
          }
        }
      }
      expect(visited.size, `H${hull.hullIndex} door graph must be connected`).toBe(hull.roomCount);
    });
  });

  it('validates enemy envelope, 3-tier flagship phases, sector archetypes, hazards, and blue options', () => {
    expect(ORACLE_ENEMY_HULL_ENVELOPE.blueprintCount).toBe(59);
    expect(ORACLE_ENEMY_HULL_ENVELOPE.rooms).toEqual([5, 21]);
    expect(ORACLE_ENEMY_HULL_ENVELOPE.tiles).toEqual([10, 54]);
    expect(ORACLE_ENEMY_HULL_ENVELOPE.hull).toEqual([5, 30]);
    expect(ORACLE_ENEMY_HULL_ENVELOPE.systemLevelCaps.shields?.maxCap).toBe(10);
    expect(ORACLE_ENEMY_HULL_ENVELOPE.systemLevelCaps.weapons?.maxCap).toBe(10);

    for (const tier of ['recruit_ae', 'standard_ae', 'veteran_ae'] as const) {
      const phases = ORACLE_FLAGSHIP_PHASES[tier];
      expect(phases.map((p) => p.phase)).toEqual([1, 2, 3]);
      expect(phases.map((p) => p.hull)).toEqual([20, 22, 20]);
      expect(phases.map((p) => p.artilleryBays.length)).toEqual([4, 3, 2]);
      expect(phases[1]?.drones).toHaveLength(4);
      const expectedIsolated = tier === 'veteran_ae' ? [2, 1, 0] : [4, 3, 2];
      expect(phases.map((p) => p.isolatedArtilleryCount)).toEqual(expectedIsolated);
    }

    expect(ORACLE_SECTOR_ARCHETYPES).toHaveLength(21);
    ORACLE_SECTOR_ARCHETYPES.forEach((sec, idx) => {
      expect(sec.archetypeIndex).toBe(idx + 1);
      expect(sec.minSector).toBeGreaterThanOrEqual(1);
      for (const [key, minVal] of Object.entries(sec.beaconBudgets)) {
        if (!key.endsWith('_min')) continue;
        const maxKey = `${key.slice(0, -4)}_max`;
        expect(minVal).toBeLessThanOrEqual(sec.beaconBudgets[maxKey]!);
      }
    });

    const validSystemIds = new Set<string>(SYSTEM_IDS);
    expect(ORACLE_BLUE_OPTION_TRIGGERS.totalChoices).toBe(211);
    const catTotal = Object.values(ORACLE_BLUE_OPTION_TRIGGERS.byCategory).reduce((sum, c) => sum + c.choices, 0);
    expect(catTotal).toBe(211);
    for (const key of Object.keys(ORACLE_BLUE_OPTION_TRIGGERS.bySystemLevel)) {
      const [sysId, lvlStr] = key.split('>=');
      expect(validSystemIds.has(sysId ?? ''), `invalid blue-option system key ${key}`).toBe(true);
      expect(Number(lvlStr)).toBeGreaterThanOrEqual(1);
    }

    expect(ORACLE_HAZARD_EVENT_COUNTS).toEqual({
      anti_ship_battery: 16,
      asteroid: 15,
      ion_storm: 8,
      nebula: 42,
      pulsar: 4,
      solar_flare: 7,
    });
    expect(Object.keys(ORACLE_AUTO_REWARD_TOP20)).toHaveLength(20);
  });
});

describe('Extended Acceptance-Criteria Contracts & Starter Door Geometry', () => {
  it('locks atmosphere, active timings, manned bonuses, hazards, species traits, and hotkey parity', () => {
    expect(ATMOSPHERE_SPEC.passiveDrainPctPerSec).toBe(1.2);
    expect(ATMOSPHERE_SPEC.refillPctPerSecByO2Level).toEqual([0, 2.4, 7.2, 10.8]);
    expect(ATMOSPHERE_SPEC.suffocationThresholdPct).toBe(5.0);
    expect(ATMOSPHERE_SPEC.suffocationDamageHpPerSec).toBe(6.4);
    expect(ATMOSPHERE_SPEC.airlockVentPctPerSec).toBe(18.0);
    expect(ATMOSPHERE_SPEC.breachDrainPctPerSec).toBe(9.0);
    expect(ATMOSPHERE_SPEC.doorBreakHpByLevel).toEqual([0, 0, 32, 64, 96]);
    expect(ATMOSPHERE_SPEC.ferricPassiveDrainPctPerSec).toBe(6.0);

    expect(POWER_JUGGLING_INVARIANTS.allowedWhilePaused).toBe(true);
    expect(POWER_JUGGLING_INVARIANTS.aetherPowerIonImmune).toBe(true);
    expect(POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec).toBe(3.0);
    expect(BOARDING_INVARIANTS.hackingClampsTargetRoomDoors).toBe(true);
    expect(BOARDING_INVARIANTS.hackerOwnsClampedDoors).toBe(true);
    expect(BOARDING_INVARIANTS.prismStasisDurationSec).toBe(12.0);
    expect(BOARDING_INVARIANTS.prismStasisCooldownSec).toBe(50.0);

    expect(ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel).toEqual([0, 5, 10, 15]);
    expect(ACTIVE_SYSTEM_TIMINGS.cloaking.dodgeBonusPct).toBe(60);
    expect(ACTIVE_SYSTEM_TIMINGS.cloaking.cooldownSec).toBe(20);
    expect(ACTIVE_SYSTEM_TIMINGS.cloaking.weaponFireDurationPenaltySec).toBe(1.0);
    expect(ACTIVE_SYSTEM_TIMINGS.shields.rechargeSecByTargetBubble).toEqual([0, 2.0, 2.0, 1.72, 1.33]);
    expect(ACTIVE_SYSTEM_TIMINGS.shields.ionLockSecPerPoint).toBe(5.0);
    expect(ACTIVE_SYSTEM_TIMINGS.shields.ionMaxStackSec).toBe(25.0);
    expect(ACTIVE_SYSTEM_TIMINGS.backupBattery).toEqual({ bonusBarsByLevel: [0, 2, 4], activeDurationSec: 30, cooldownSec: 20 });
    expect(ACTIVE_SYSTEM_TIMINGS.teleporter.cooldownSecByLevel).toEqual([0, 20, 15, 10]);
    expect(ACTIVE_SYSTEM_TIMINGS.hacking.durationSecByLevel).toEqual([0, 4, 7, 10]);
    expect(ACTIVE_SYSTEM_TIMINGS.hacking.dronePartCost).toBe(1);
    expect(ACTIVE_SYSTEM_TIMINGS.mindControl.durationSecByLevel).toEqual([0, 14, 20, 28]);
    expect(ACTIVE_SYSTEM_TIMINGS.mindControl.cancelsEnemyMindControl).toBe(true);
    expect(ACTIVE_SYSTEM_TIMINGS.medbay.healHpPerSecByLevel).toEqual([0, 6.4, 9.6, 19.2]);
    expect(ACTIVE_SYSTEM_TIMINGS.cloneBay.reviveSecByLevel).toEqual([0, 12, 9, 7]);
    expect(ACTIVE_SYSTEM_TIMINGS.cloneBay.jumpHealHpByLevel).toEqual([0, 8, 16, 25]);

    expect(MANNED_STATION_BONUSES.dodgePctByRank).toEqual([5, 7, 10]);
    expect(MANNED_STATION_BONUSES.autopilotRetentionByLevel).toEqual([0, 0, 0.5, 0.8]);

    expect(HAZARD_TIMING_SPECS.asteroids.dodgeable).toBe(true);
    expect(HAZARD_TIMING_SPECS.solar_flare.shieldMitigated).toBe(true);
    expect(HAZARD_TIMING_SPECS.pulsar.dodgeable).toBe(true);
    expect(HAZARD_TIMING_SPECS.ion_storm.halvesReactor).toBe(true);
    expect(HAZARD_TIMING_SPECS.anti_ship_battery.breachChancePct).toBe(100);

    expect(SECTOR_ECONOMY_SPEC.hullRepairCostBySector).toEqual([2, 2, 3, 3, 3, 4, 4, 4]);
    expect(SECTOR_ECONOMY_SPEC.difficultyScrapMultiplier).toEqual({ recruit: 1.25, standard: 1.0, veteran: 0.85 });
    expect(SECTOR_ECONOMY_SPEC.startingScrapByDifficulty).toEqual({ recruit: 30, standard: 10, veteran: 10 });
    expect(CREW_SKILL_XP_THRESHOLDS).toEqual({
      piloting: [15, 30],
      engines: [15, 30],
      shields: [55, 110],
      weapons: [65, 130],
      repair: [18, 36],
      combat: [8, 16],
    });

    expect(SPECIES_SPECS.terran.xpThresholdMult).toBe(0.9);
    expect(SPECIES_SPECS.vexil.repairRateMult).toBe(2.0);
    expect(SPECIES_SPECS.chitin.combatDamageMult).toBe(1.5);
    expect(SPECIES_SPECS.basalt.fireImmune).toBe(true);
    expect(SPECIES_SPECS.aether.bonusSystemPower).toBe(1);
    expect(SPECIES_SPECS.mycel.mindControlImmune).toBe(true);
    expect(SPECIES_SPECS.ferric.suffocationDamageMult).toBe(0);
    expect(SPECIES_SPECS.prism.suffocationDamageMult).toBe(0.5);
    expect(SPECIES_SPECS.prism.hasStasisSealAbility).toBe(true);
    expect(PLAYTEST_DRAWER_HOTKEY).toBe('F9');

    // Remaining system parity rows not individually asserted in contracts.test.ts
    const expectedSteps: Partial<Record<SystemId, readonly number[]>> = {
      drones: [10, 20, 30, 45, 60, 80, 100],
      oxygen: [25, 50],
      medbay: [35, 45],
      clone_bay: [35, 45],
      cloaking: [30, 50],
      teleporter: [30, 60],
      hacking: [35, 60],
      mind_control: [30, 60],
      artillery: [30, 50, 80],
      piloting: [20, 50],
      doors: [35, 50],
      sensors: [25, 40],
      backup_battery: [50],
    };
    for (const [id, costs] of Object.entries(expectedSteps) as [SystemId, readonly number[]][]) {
      expect(SYSTEM_PARITY_TABLE[id].stepUpgradeCosts).toEqual(costs);
    }
    expect(SYSTEM_PARITY_TABLE.medbay.mutuallyExclusiveWith).toBe('clone_bay');
    expect(SYSTEM_PARITY_TABLE.clone_bay.mutuallyExclusiveWith).toBe('medbay');
  });

  it('covers blue-option weapon_id, drone_id, boundary equality, and empty/unmounted exclusion', () => {
    const emptySubject: BlueOptionQuerySubject = {
      systemLevels: { sensors: 2 },
      livingCrewSpecies: [],
      mountedWeapons: [],
      equippedDrones: [],
      installedAugmentIds: [],
      resources: { scrap: 25, fuel: 0, ordnance: 0, droneParts: 0 },
    };
    expect(matchBlueOption({ kind: 'system_level', systemId: 'sensors', minLevel: 2 }, emptySubject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'weapon_id', weaponId: 'arc_disruptor_2' }, emptySubject).eligible).toBe(false);
    expect(matchBlueOption({ kind: 'drone_id', droneId: 'd_repair' }, emptySubject).eligible).toBe(false);
    expect(matchBlueOption({ kind: 'min_resource', resource: 'scrap', amount: 25 }, emptySubject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'min_resource', resource: 'scrap', amount: 26 }, emptySubject).eligible).toBe(false);

    const equippedSubject: BlueOptionQuerySubject = {
      ...emptySubject,
      mountedWeapons: [{ id: 'arc_disruptor_2', tags: ['ion'] }],
      equippedDrones: [{ id: 'd_repair', role: 'repair' }],
    };
    expect(matchBlueOption({ kind: 'weapon_id', weaponId: 'arc_disruptor_2' }, equippedSubject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'drone_id', droneId: 'd_repair' }, equippedSubject).eligible).toBe(true);
  });

  it('verifies Vanguard Mk.I weapon refs, start systems, and exact door-to-room edge adjacency', () => {
    const bp = VANGUARD_A_BLUEPRINT;
    const weaponIds = new Set(CORE_WEAPON_ARCHETYPES.map((w) => w.id));
    for (const id of bp.startWeaponIds) {
      expect(weaponIds.has(id), `unknown starter weapon ${id}`).toBe(true);
    }

    const roomById = new Map(bp.rooms.map((r) => [r.id, r]));
    const roomSystems = bp.rooms.filter((r) => r.systemId !== null).map((r) => r.systemId!).sort();
    expect(roomSystems).toEqual(Object.keys(bp.startSystemLevels).sort());

    for (const door of bp.doors) {
      if (door.isAirlock) {
        const attachedId = door.roomA === -1 ? door.roomB : door.roomA;
        const side = door.roomA === -1 ? 'pos' : 'neg';
        const room = roomById.get(attachedId);
        expect(room).toBeDefined();
        expect(isDoorAdjacentToRoomEdge(door.gridX, door.gridY, door.orientation, room!, side), `airlock ${door.id}`).toBe(true);
      } else {
        const roomA = roomById.get(door.roomA)!;
        const roomB = roomById.get(door.roomB)!;
        expect(isDoorAdjacentToRoomEdge(door.gridX, door.gridY, door.orientation, roomA, 'neg'), `door ${door.id} roomA`).toBe(true);
        expect(isDoorAdjacentToRoomEdge(door.gridX, door.gridY, door.orientation, roomB, 'pos'), `door ${door.id} roomB`).toBe(true);
      }
    }
  });
});
