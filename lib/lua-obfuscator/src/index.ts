/**
 * LuarGuard V2 Enhanced – Complete Lua Obfuscator
 *
 * Features:
 *  1.  Confusable identifier renaming
 *  2.  Multi-method string encryption (XOR / ADD / FLIP)
 *  3.  Enhanced number obfuscation (7 strategies)
 *  4.  Unified constant pool  ← extended: includes Roblox API names + decoy pool
 *  5.  Improved junk code     ← only fresh vars, occasional dead-else injection
 *  6.  Opaque predicates
 *  7.  Fake state-machine dead code
 *  8.  Control-flow flattening (NEW – conservative scope)
 *  9.  Roblox API call obfuscation (NEW)
 * 10.  Decoy constant pool (NEW)
 *
 * Fixes applied (V2 Enhanced – Bug-fixed):
 *  FIX 1: Colon-method handling – two-pass replace; obj:Method(…) passes obj as first arg
 *  FIX 2: Varargs filtering in liftLocalVariables – "…" excluded from liftedDecls
 *  FIX 3: Multi-return in flattenFunction – "return a, b" emitted directly, no _ret= a, b
 *  FIX 4: Empty function bodies skipped in applyCFF
 *  FIX 5: ROBLOX_API_NAMES expanded to 90+ entries
 *  FIX 6: Case-sensitivity comment added above ROBLOX_API_NAMES
 *  FIX 7: ~ XOR operator replaced with bit32.bxor() for LuaU/Roblox compatibility
 *  FIX 8: flattenFunction while-loop now has else break to prevent infinite loops
 */

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

type TokenType = 'comment' | 'string' | 'longstring' | 'number' | 'identifier' | 'other';
interface Token { type: TokenType; value: string; quote?: string; }
type StringMethod = 'xor' | 'add' | 'flip';

export interface ObfuscateOptions {
  renameIdentifiers?:  boolean;
  encryptStrings?:     boolean;
  obfuscateNumbers?:   boolean;
  constantPacking?:    boolean;
  injectJunk?:         boolean;
  opaquePredicate?:    boolean;
  fakeStateMachines?:  boolean;
  // V2 Enhanced
  flattenControlFlow?: boolean;
  obfuscateApiCalls?:  boolean;
  decoyPools?:         boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1.  SEEDED RNG  (Mulberry32)
// ─────────────────────────────────────────────────────────────────────────────

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2.  TOKENIZER
// ─────────────────────────────────────────────────────────────────────────────

const LUA_KEYWORDS = new Set([
  'and','break','do','else','elseif','end','false','for',
  'function','goto','if','in','local','nil','not','or',
  'repeat','return','then','true','until','while',
]);

const LUA_GLOBALS = new Set([
  'print','pairs','ipairs','next','type','tostring','tonumber',
  'setmetatable','getmetatable','rawget','rawset','rawequal','rawlen',
  'select','unpack','pcall','xpcall','error','assert','require',
  'load','loadstring','dofile','loadfile','collectgarbage',
  'string','table','math','os','io','coroutine','debug','utf8',
  'game','workspace','script','wait','spawn','delay','tick',
  'Instance','Vector3','Vector2','CFrame','Color3','UDim2','UDim',
  'Enum','BrickColor','Ray','Region3','TweenInfo','ColorSequence',
  'NumberSequence','NumberRange','PhysicalProperties',
  '_G','_VERSION','shared','self','true','false','nil',
  'bit32','task','RunService','Players','ReplicatedStorage',
  'HttpService','TweenService','UserInputService',
]);

function matchLongBracketStart(src: string, pos: number): { contentStart: number; level: number } | null {
  if (src[pos] !== '[') return null;
  let j = pos + 1; let level = 0;
  while (src[j] === '=') { level++; j++; }
  if (src[j] === '[') return { contentStart: pos, level };
  return null;
}

function findLongBracketEnd(src: string, startPos: number, level: number): number {
  const close = ']' + '='.repeat(level) + ']';
  const idx = src.indexOf(close, startPos);
  return idx === -1 ? src.length : idx + close.length;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0; const n = source.length;
  while (i < n) {
    const c = source[i];
    if (c === '-' && source[i + 1] === '-') {
      const ls = matchLongBracketStart(source, i + 2);
      if (ls) {
        const end = findLongBracketEnd(source, ls.contentStart, ls.level);
        tokens.push({ type: 'comment', value: source.slice(i, end) }); i = end; continue;
      } else {
        let j = i; while (j < n && source[j] !== '\n') j++;
        tokens.push({ type: 'comment', value: source.slice(i, j) }); i = j; continue;
      }
    }
    if (c === '[') {
      const ls = matchLongBracketStart(source, i);
      if (ls) {
        const end = findLongBracketEnd(source, ls.contentStart, ls.level);
        tokens.push({ type: 'longstring', value: source.slice(i, end) }); i = end; continue;
      }
    }
    if (c === '"' || c === "'") {
      const quote = c; let j = i + 1; let escaped = false;
      while (j < n) {
        if (source[j] === '\\' && !escaped) { escaped = true; j++; continue; }
        if (source[j] === quote && !escaped) { j++; break; }
        escaped = false; j++;
      }
      tokens.push({ type: 'string', value: source.slice(i, j), quote }); i = j; continue;
    }
    if (/[0-9]/.test(c!) || (c === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      let j = i;
      if (c === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
        j = i + 2; while (j < n && /[0-9a-fA-F_]/.test(source[j]!)) j++;
        tokens.push({ type: 'number', value: source.slice(i, j) }); i = j; continue;
      }
      while (j < n && /[0-9.]/.test(source[j]!)) j++;
      if (source[j] === 'e' || source[j] === 'E') {
        j++; if (source[j] === '+' || source[j] === '-') j++;
        while (j < n && /[0-9]/.test(source[j]!)) j++;
      }
      tokens.push({ type: 'number', value: source.slice(i, j) }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c!)) {
      let j = i; while (j < n && /[A-Za-z0-9_]/.test(source[j]!)) j++;
      tokens.push({ type: 'identifier', value: source.slice(i, j) }); i = j; continue;
    }
    tokens.push({ type: 'other', value: c! }); i++;
  }
  return tokens;
}

function prevMeaningful(tokens: Token[], idx: number): Token | null {
  for (let i = idx - 1; i >= 0; i--) {
    const t = tokens[i]!; if (t.type === 'other' && /^\s$/.test(t.value)) continue; return t;
  } return null;
}
function nextMeaningful(tokens: Token[], idx: number): Token | null {
  for (let i = idx + 1; i < tokens.length; i++) {
    const t = tokens[i]!; if (t.type === 'other' && /^\s$/.test(t.value)) continue; return t;
  } return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3.  CONFUSABLE NAME GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

const START_CHARS = ['l', 'I', 'O', '_'];
const MID_CHARS   = ['l', 'I', 'O', '_', '0'];

function pickR<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function makeConfusableName(rng: () => number, existing: Set<string>): string {
  const minLen = 5 + Math.floor(rng() * 6);
  let attempt = 0;
  while (attempt < 500) {
    let name = pickR(START_CHARS, rng);
    for (let k = 1; k < minLen; k++) name += pickR(MID_CHARS, rng);
    if (!existing.has(name) && !LUA_KEYWORDS.has(name) && !LUA_GLOBALS.has(name)) {
      existing.add(name); return name;
    }
    attempt++;
  }
  let n = existing.size;
  while (existing.has(`_obf_${n}`)) n++;
  existing.add(`_obf_${n}`); return `_obf_${n}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.  IDENTIFIER RENAMING
// ─────────────────────────────────────────────────────────────────────────────

function collectRenameableIdentifiers(tokens: Token[]): Set<string> {
  const names = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.type !== 'identifier') continue;
    if (LUA_KEYWORDS.has(tok.value) || LUA_GLOBALS.has(tok.value)) continue;
    const prev = prevMeaningful(tokens, i);
    if (prev?.type === 'other' && (prev.value === '.' || prev.value === ':')) continue;
    const nxt = nextMeaningful(tokens, i);
    if (nxt?.type === 'other' && nxt.value === '=') {
      const nn = nextMeaningful(tokens, tokens.indexOf(nxt));
      const isDouble = nn?.type === 'other' && nn.value === '=';
      if (!isDouble && prev?.type === 'other' && (prev.value === '{' || prev.value === ',')) continue;
    }
    names.add(tok.value);
  }
  return names;
}

function buildRenameMap(names: Set<string>, rng: () => number): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const name of names) map.set(name, makeConfusableName(rng, used));
  return map;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.  STRING ENCRYPTION
// ─────────────────────────────────────────────────────────────────────────────

function resolveLuaEscapes(str: string): string {
  let result = '';
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '\\' && i + 1 < str.length) {
      const nxt = str[i + 1];
      switch (nxt) {
        case 'n':  result += '\n'; i++; break;
        case 't':  result += '\t'; i++; break;
        case 'r':  result += '\r'; i++; break;
        case '\\': result += '\\'; i++; break;
        case '"':  result += '"';  i++; break;
        case "'":  result += "'";  i++; break;
        case 'a':  result += '\x07'; i++; break;
        case 'b':  result += '\b'; i++; break;
        default:   result += nxt;  i++; break;
      }
    } else { result += str[i]; }
  }
  return result;
}

function encryptBytes(s: string, method: StringMethod, key: number): number[] {
  const bytes: number[] = [];
  for (let k = 0; k < s.length; k++) {
    const c = s.charCodeAt(k);
    switch (method) {
      // FIX 7: XOR done in JS (host side); the Lua decoder uses bit32.bxor
      case 'xor':  bytes.push(c ^ key); break;
      case 'add':  bytes.push((c + key) % 256); break;
      case 'flip': bytes.push(255 - (c ^ key)); break;
    }
  }
  return bytes;
}

/**
 * Build a Lua decoder function.
 * Uses a pure-Lua bxor helper (works in Lua 5.1 environments, no bit32 dependency).
 */
function buildDecoder(fnName: string, method: StringMethod, rng: () => number): string {
  const used = new Set<string>();
  const varR  = makeConfusableName(rng, used);
  const varI  = makeConfusableName(rng, used);
  const varC  = makeConfusableName(rng, used);
  const argB  = makeConfusableName(rng, used);
  const argK  = makeConfusableName(rng, used);
  const varBx = makeConfusableName(rng, used);

  let body: string;
  switch (method) {
    case 'xor':
      body =
        `  local function ${varBx}(${varC},${varI})\n` +
        `    local ${varR},${argB}=0,1\n` +
        `    while ${varC}>0 or ${varI}>0 do\n` +
        `      if (${varC}%2) ~= (${varI}%2) then ${varR} = ${varR} + ${argB} end\n` +
        `      ${varC} = math.floor(${varC}/2); ${varI} = math.floor(${varI}/2); ${argB} = ${argB} * 2\n` +
        `    end\n` +
        `    return ${varR}\n` +
        `  end\n` +
        `  local ${varC}={}\n` +
        `  for ${varI}=1,#${argB} do\n` +
        `    ${varC}[${varI}]=string.char(${varBx}(${argB}[${varI}],${argK}))\n` +
        `  end\n` +
        `  return table.concat(${varC})\n`;
      break;
    case 'add':
      body =
        `  local ${varR}={}\n` +
        `  for ${varI}=1,#${argB} do\n` +
        `    ${varR}[${varI}] = (function(${varC}) if ${varC} < 0 then ${varC} = ${varC} + 256 end; return string.char(${varC}) end)(${argB}[${varI}] - ${argK})\n` +
        `  end\n` +
        `  return table.concat(${varR})\n`;
      break;
    case 'flip':
      body =
        `  local function ${varBx}(${varC},${varI})\n` +
        `    local ${varR},${argB}=0,1\n` +
        `    while ${varC}>0 or ${varI}>0 do\n` +
        `      if (${varC}%2) ~= (${varI}%2) then ${varR} = ${varR} + ${argB} end\n` +
        `      ${varC} = math.floor(${varC}/2); ${varI} = math.floor(${varI}/2); ${argB} = ${argB} * 2\n` +
        `    end\n` +
        `    return ${varR}\n` +
        `  end\n` +
        `  local ${varC}={}\n` +
        `  for ${varI}=1,#${argB} do\n` +
        `    ${varC}[${varI}]=string.char(${varBx}(255-${argB}[${varI}],${argK}))\n` +
        `  end\n` +
        `  return table.concat(${varC})\n`;
      break;
  }

  return `local function ${fnName}(${argB},${argK})\n${body}end\n`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.  NUMBER OBFUSCATION  (7 strategies)
// ─────────────────────────────────────────────────────────────────────────────

function ri(min: number, max: number, rng: () => number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function obfuscateInt(value: number, rng: () => number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0x7fffffff) return String(value);
  if (value <= 1) return String(value);
  const strategy = Math.floor(rng() * 7);
  const off = 1 + Math.floor(rng() * Math.min(value - 1, 50));
  switch (strategy) {
    case 0: return `0x${value.toString(16).toUpperCase()}`;
    case 1: return `(${off}+${value - off})`;
    case 2: return `(${value + off}-${off})`;
    case 3: {
      for (let d = 2; d <= 12; d++) if (value % d === 0) return `(${d}*(${value / d}))`;
      return `(${off}+${value - off})`;
    }
    case 4: return `(0x${value.toString(16).toUpperCase()})`;
    case 5: {
      const hi = value >> 4; const lo = value & 0xf;
      if (hi > 0) return `(0x${hi.toString(16).toUpperCase()}*0x10+${lo})`;
      return `(0x${value.toString(16).toUpperCase()})`;
    }
    case 6: {
      // Pure-Lua XOR decomposition: (a - offset) where offset = a - value
      const a = value + ri(1, 50, rng);
      return `(${a}-${a - value})`;
    }
    default: return String(value);
  }
}

function obfuscateNumberToken(raw: string, rng: () => number): string {
  if (raw.startsWith('0x') || raw.startsWith('0X') || raw.includes('.') || raw.includes('e') || raw.includes('E')) return raw;
  const n = parseInt(raw, 10);
  if (isNaN(n)) return raw;
  return obfuscateInt(n, rng);
}

// ─────────────────────────────────────────────────────────────────────────────
// 7.  CONSTANT PACKING  (unified – covers string literals + API names)
// ─────────────────────────────────────────────────────────────────────────────

interface ConstantEntry { bytes: number[]; key: number; method: StringMethod; }
interface ConstantPack {
  tableName:   string;
  decoderName: string;
  method:      StringMethod;
  entries:     ConstantEntry[];
  indexMap:    Map<string, number>;  // plaintext string → 1-based index
}

function buildConstantPack(
  strings: string[],
  rng: () => number,
  namePool: Set<string>,
  rawTokens = true,
): ConstantPack {
  const tableName   = makeConfusableName(rng, namePool);
  const decoderName = makeConfusableName(rng, namePool);
  const method = (['xor', 'add', 'flip'] as StringMethod[])[Math.floor(rng() * 3)]!;

  const unique = [...new Set(strings)];
  // shuffle
  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [unique[i], unique[j]] = [unique[j]!, unique[i]!];
  }

  const indexMap = new Map<string, number>();
  const entries: ConstantEntry[] = [];

  for (let idx = 0; idx < unique.length; idx++) {
    const raw = unique[idx]!;
    const inner = rawTokens ? resolveLuaEscapes(raw.slice(1, -1)) : raw;
    const key = 1 + Math.floor(rng() * 253);
    const bytes = encryptBytes(inner, method, key);
    entries.push({ bytes, key, method });
    indexMap.set(raw, idx + 1);
  }

  return { tableName, decoderName, method, entries, indexMap };
}

function renderConstantPack(pack: ConstantPack): string {
  const rows = pack.entries.map(e => `{${e.bytes.join(',')}}`).join(',');
  return (
    `local ${pack.tableName}={${rows}}\n` +
    buildDecoder(pack.decoderName, pack.method, createRng(pack.entries.length * 7 + 1))
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 8.  DECOY CONSTANT POOL
// ─────────────────────────────────────────────────────────────────────────────

function buildDecoyPool(rng: () => number, namePool: Set<string>): string {
  const decoys = [
    'authenticate', 'session_token', 'validate', 'checksum',
    'encrypted_key', 'obfuscated', 'protected', 'secure_hash',
    'runtime_check', 'anti_tamper',
  ];
  const pack = buildConstantPack(decoys, rng, namePool, false);
  return renderConstantPack(pack) + '\n-- decoy\n';
}

// ─────────────────────────────────────────────────────────────────────────────
// 9.  OPAQUE PREDICATES
// ─────────────────────────────────────────────────────────────────────────────

function alwaysTrue(rng: () => number): string {
  const choices = [
    '(1==1)', `(math.floor(math.sqrt(${ri(4,9,rng)*ri(4,9,rng)}))>0)`,
    `(type(nil)=="nil")`, `(#{}==0)`,
    `((${ri(3,15,rng)}+${ri(3,15,rng)})>0)`,
  ];
  return pickR(choices, rng);
}

function alwaysFalse(rng: () => number): string {
  const choices = [
    '(1==2)', '(false)', `(${ri(1,9,rng)}<0)`,
    `(type(1)=="string")`, '(nil==true)',
  ];
  return pickR(choices, rng);
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. IMPROVED JUNK CODE INJECTION
// ─────────────────────────────────────────────────────────────────────────────

function randomJunkLine(rng: () => number, freshPool: Set<string>): string {
  const kind = Math.floor(rng() * 8);
  const v = makeConfusableName(rng, freshPool);
  switch (kind) {
    case 0: { const a = ri(1,99,rng); const b = ri(1,99,rng); return `local ${v}=${a}+${b}`; }
    case 1: { const a = ri(1,9,rng); const b = ri(10,99,rng); return `local ${v}={${a},${b},nil}`; }
    case 2: return `if ${alwaysFalse(rng)} then local ${v}=0 end`;
    case 3: { const v2 = makeConfusableName(rng, freshPool); return `local function ${v}() local ${v2}=1 return ${v2} end`; }
    case 4: {
      const a = ri(1,99,rng); const b = ri(1,99,rng);
      return `local ${v}=${a}*${b}+${ri(1,9,rng)}`;
    }
    case 5: return `local ${v}=(function() return nil end)()`;
    case 6: { const v2 = makeConfusableName(rng, freshPool); return `local ${v}=0 if ${alwaysTrue(rng)} then ${v}=${ri(1,9,rng)} end`; }
    case 7: { const a=ri(2,20,rng),b=ri(2,20,rng),c=ri(2,20,rng); return `local ${v}=(${a}*${b})+${c}-(${a}*${b}+${c})`; }
    default: return `local ${v}=nil`;
  }
}

function injectJunk(code: string, rng: () => number, globalNamePool: Set<string>): string {
  const lines = code.split('\n');
  const result: string[] = [];
  const stmtEnd = /\bend\b|\buntil\b|;\s*$|^local\s+/;

  for (const line of lines) {
    result.push(line);
    if (stmtEnd.test(line) && rng() < 0.35) {
      const freshPool = new Set<string>(globalNamePool);
      const count = rng() < 0.6 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const junk = randomJunkLine(rng, freshPool);
        result.push(junk);
        const nameMatch = junk.match(/local\s+(function\s+)?([A-Za-z_Ol0I][A-Za-z0-9_Ol0I]*)/);
        if (nameMatch) globalNamePool.add(nameMatch[2]!);
      }
      if (rng() < 0.12) {
        const fv = makeConfusableName(rng, globalNamePool);
        result.push(`if ${alwaysFalse(rng)} then local ${fv}=${ri(1,100,rng)} end`);
      }
    }
  }
  return result.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// 11. FAKE CFF DEAD CODE
// ─────────────────────────────────────────────────────────────────────────────

function fakeCffBlock(rng: () => number, namePool: Set<string>): string {
  const stateVar  = makeConfusableName(rng, namePool);
  const numStates = ri(3, 6, rng);
  const stateIds  = Array.from({ length: numStates }, () => ri(100, 999, rng));
  const junk      = makeConfusableName(rng, namePool);

  let block = `if ${alwaysFalse(rng)} then\n`;
  block += `  local ${stateVar}=${stateIds[0]}\n`;
  block += `  while true do\n`;
  for (let i = 0; i < stateIds.length; i++) {
    const sid = stateIds[i]!;
    const next = stateIds[(i + 1) % stateIds.length]!;
    block += `    if ${stateVar}==${sid} then\n`;
    block += `      local ${junk}=${ri(1,99,rng)}+${ri(1,99,rng)}\n`;
    block += `      ${stateVar}=${next}\n`;
    if (i === stateIds.length - 1) block += `      break\n`;
    block += `    end\n`;
  }
  block += `  end\nend\n`;
  return block;
}

function addFakeCffBlocks(code: string, rng: () => number, namePool: Set<string>): string {
  const lines = code.split('\n');
  const result: string[] = [];
  for (const line of lines) {
    result.push(line);
    if (/^\s*end\s*$/.test(line) && rng() < 0.25) result.push(fakeCffBlock(rng, namePool));
  }
  return result.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// 12. CONTROL FLOW FLATTENING
// ─────────────────────────────────────────────────────────────────────────────

interface CffBlock {
  stateId:  number;
  lines:    string[];
  next:
    | { kind: 'goto';   toId: number }
    | { kind: 'branch'; cond: string; thenId: number; elseId: number }
    | { kind: 'return'; expr: string }
    | { kind: 'done' };
}

function rstate(rng: () => number): number {
  return 1 + Math.floor(rng() * 9998);
}

export function qualifiesForFlattening(bodyLines: string[]): boolean {
  if (bodyLines.some(l => /\b(for|while|repeat)\b/.test(l))) return false;
  if (bodyLines.some(l => /\bfunction\b/.test(l))) return false;
  let depth = 0;
  for (const l of bodyLines) {
    depth += (l.match(/\bif\b/g) || []).length;
    if (depth > 1) return false;
    depth -= (l.match(/\bend\b/g) || []).length;
    if (depth < 0) depth = 0;
  }
  return true;
}

export function liftLocalVariables(lines: string[]): { liftedDecls: string[]; lines: string[] } {
  const liftedDecls: string[] = [];
  const outLines: string[] = [];

  for (const line of lines) {
    const withAssign = line.match(/^(\s*)local\s+([A-Za-z_][A-Za-z0-9_,\s]*?)\s*=(.+)$/);
    if (withAssign) {
      const indent = withAssign[1]!;
      const names = withAssign[2]!.split(',').map(s => s.trim()).filter(s => s && s !== '...');
      names.forEach(n => { if (!liftedDecls.includes(n)) liftedDecls.push(n); });
      outLines.push(`${indent}${withAssign[2]!.trim()} =${withAssign[3]!}`);
      continue;
    }
    const declOnly = line.match(/^(\s*)local\s+([A-Za-z_][A-Za-z0-9_,\s]*?)\s*$/);
    if (declOnly) {
      const names = declOnly[2]!.split(',').map(s => s.trim()).filter(s => s && s !== '...');
      names.forEach(n => { if (!liftedDecls.includes(n)) liftedDecls.push(n); });
      continue;
    }
    outLines.push(line);
  }
  return { liftedDecls, lines: outLines };
}

export function buildBasicBlocks(lines: string[], rng: () => number): CffBlock[] | null {
  const blocks: CffBlock[] = [];
  let i = 0;

  function makeBlock(): CffBlock {
    const b: CffBlock = { stateId: rstate(rng), lines: [], next: { kind: 'done' } };
    blocks.push(b);
    return b;
  }

  let cur = makeBlock();

  try {
    while (i < lines.length) {
      const raw = lines[i]!;
      const trimmed = raw.trim();

      if (trimmed === '' || trimmed.startsWith('--')) { i++; continue; }

      const retM = trimmed.match(/^return\s*(.*?)\s*$/);
      if (retM) {
        cur.next = { kind: 'return', expr: retM[1]! };
        i++;
        cur = makeBlock();
        continue;
      }

      const ifM = trimmed.match(/^if\s+(.+?)\s+then\s*$/);
      if (ifM) {
        const cond = ifM[1]!;
        i++;

        const thenBlk = makeBlock();
        const elseBlk = makeBlock();
        const contBlk = makeBlock();

        cur.next = { kind: 'branch', cond, thenId: thenBlk.stateId, elseId: elseBlk.stateId };

        let activeThen = thenBlk;
        while (i < lines.length) {
          const tl = lines[i]!.trim();
          if (tl === 'else' || tl === 'end') break;
          const tr = tl.match(/^return\s*(.*?)\s*$/);
          if (tr) {
            activeThen.next = { kind: 'return', expr: tr[1]! };
            i++; break;
          }
          if (tl !== '') activeThen.lines.push(lines[i]!);
          i++;
        }
        if (activeThen.next.kind === 'done') activeThen.next = { kind: 'goto', toId: contBlk.stateId };

        let activeElse = elseBlk;
        if (lines[i]?.trim() === 'else') {
          i++;
          while (i < lines.length) {
            const el = lines[i]!.trim();
            if (el === 'end') break;
            const er = el.match(/^return\s*(.*?)\s*$/);
            if (er) {
              activeElse.next = { kind: 'return', expr: er[1]! };
              i++; break;
            }
            if (el !== '') activeElse.lines.push(lines[i]!);
            i++;
          }
        }
        if (activeElse.next.kind === 'done') activeElse.next = { kind: 'goto', toId: contBlk.stateId };

        if (lines[i]?.trim() === 'end') i++;

        cur = contBlk;
        continue;
      }

      cur.lines.push(raw);
      i++;
    }
  } catch {
    return null;
  }

  return blocks;
}

/**
 * Emit a state machine from an array of CffBlocks.
 * FIX 3: Multi-return → emitted directly.
 * FIX 8: Added `else break end` so the while loop always terminates.
 */
export function flattenFunction(
  blocks: CffBlock[],
  liftedDecls: string[],
  funcSignature: string,
  rng: () => number,
  namePool: Set<string>,
): string {
  if (blocks.length === 0) return '';

  const stateVar = makeConfusableName(rng, namePool);
  const retVar   = makeConfusableName(rng, namePool);

  const fakeCount = Math.max(1, Math.round(blocks.length * (0.2 + rng() * 0.1)));
  const fakeBlocks: CffBlock[] = [];
  for (let f = 0; f < fakeCount; f++) {
    const jv = makeConfusableName(rng, namePool);
    fakeBlocks.push({
      stateId: rstate(rng),
      lines: [`local ${jv}=${ri(1,99,rng)}*${ri(1,99,rng)}`],
      next: { kind: 'done' },
    });
  }

  const allBlocks = [...blocks, ...fakeBlocks];
  for (let i = allBlocks.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [allBlocks[i], allBlocks[j]] = [allBlocks[j]!, allBlocks[i]!];
  }

  const initState = blocks[0]!.stateId;

  let out = `${funcSignature}\n`;

  if (liftedDecls.length > 0) out += `  local ${liftedDecls.join(', ')}\n`;
  out += `  local ${retVar}\n`;
  out += `  local ${stateVar}=${initState}\n`;
  out += `  while true do\n`;

  let first = true;
  for (const blk of allBlocks) {
    const kw = first ? 'if' : 'elseif';
    first = false;
    out += `    ${kw} ${stateVar}==${blk.stateId} then\n`;
    for (const ln of blk.lines) out += `      ${ln.trim()}\n`;

    const nx = blk.next;
    if (nx.kind === 'goto')   out += `      ${stateVar}=${nx.toId}\n`;
    if (nx.kind === 'branch') out += `      if ${nx.cond} then ${stateVar}=${nx.thenId} else ${stateVar}=${nx.elseId} end\n`;
    if (nx.kind === 'return') {
      const expr = nx.expr.trim();
      if (expr.includes(',')) {
        out += `      return ${expr}\n`;
      } else if (expr === '') {
        out += `      return\n`;
      } else {
        out += `      ${retVar}=${expr}\n      return ${retVar}\n`;
      }
    }
    if (nx.kind === 'done') out += `      break\n`;
  }

  // FIX 8: else break ensures the while loop always terminates even if
  // an unexpected state is reached (prevents infinite loops in LuaU).
  out += `    else\n      break\n    end\n  end\nend\n`;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: find functions in source text and apply CFF
// ─────────────────────────────────────────────────────────────────────────────

function findMatchingEnd(src: string, fromPos: number): number {
  let depth = 1;
  let i = fromPos;
  const n = src.length;

  while (i < n && depth > 0) {
    if (src[i] === '"' || src[i] === "'") {
      const q = src[i]; i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') i++;
        i++;
      }
      i++; continue;
    }
    if (src[i] === '[') {
      const ls = matchLongBracketStart(src, i);
      if (ls) { i = findLongBracketEnd(src, ls.contentStart, ls.level); continue; }
    }
    if (src[i] === '-' && src[i+1] === '-') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (/[A-Za-z_]/.test(src[i]!)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      const w = src.slice(i, j);
      if (w === 'if' || w === 'do' || w === 'function') depth++;
      else if (w === 'end') {
        depth--;
        if (depth === 0) return j;
      }
      i = j; continue;
    }
    i++;
  }
  return -1;
}

function applyCFF(source: string, rng: () => number, namePool: Set<string>): string {
  const funcRe = /\b((?:local\s+)?function\s+[A-Za-z_][A-Za-z0-9_.]*\s*\([^)]*\))/g;
  const parts: string[] = [];
  let lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = funcRe.exec(source)) !== null) {
    const headerEnd = m.index + m[0].length;
    const endPos = findMatchingEnd(source, headerEnd);
    if (endPos === -1) continue;

    const bodyText = source.slice(headerEnd, endPos - 3);
    const bodyLines = bodyText.split('\n');

    if (!qualifiesForFlattening(bodyLines)) continue;

    const { liftedDecls, lines: lifted } = liftLocalVariables(bodyLines);
    const blocks = buildBasicBlocks(lifted, rng);
    if (!blocks || blocks.length === 0) continue;

    if (blocks.every(b => b.lines.length === 0 && b.next.kind === 'done')) continue;

    const flattened = flattenFunction(blocks, liftedDecls, m[1]!, rng, namePool);
    if (!flattened) continue;

    parts.push(source.slice(lastIndex, m.index));
    parts.push(flattened);
    lastIndex = endPos;

    funcRe.lastIndex = lastIndex;
  }

  parts.push(source.slice(lastIndex));
  return parts.join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// 13. ROBLOX API CALL OBFUSCATION
// ─────────────────────────────────────────────────────────────────────────────

const ROBLOX_API_NAMES = new Set([
  'Players','ReplicatedStorage','RunService','UserInputService','TweenService','HttpService',
  'ServerStorage','Lighting','StarterGui','StarterPack','StarterPlayerScripts','Workspace',
  'GetChildren','GetDescendants','FindFirstChild','FindFirstAncestor',
  'WaitForChild','IsA','Destroy','Clone','GetFullName','IsAncestorOf','IsDescendantOf',
  'GetAttribute','SetAttribute','GetAttributes',
  'Connect','Disconnect','Wait','Fire','BindToClose',
  'Changed','ChildAdded','ChildRemoved','DescendantAdded','DescendantRemoving',
  'Touched','TouchEnded',
  'InputBegan','InputEnded','InputChanged',
  'Heartbeat','RenderStepped','Stepped',
  'Parent','Name','ClassName','Archivable',
  'LocalPlayer','Character','UserId','DisplayName',
  'Create','Play','Cancel','Pause',
  'new','Position','Rotation','Size','CFrame','Velocity',
  'LookVector','RightVector','UpVector',
  'IsKeyDown','IsGamepadButtonDown','GetKeysPressed','GetMouseLocation',
  'FireServer','InvokeServer','FireClient','InvokeClient',
  'FireAllClients','OnClientEvent','OnServerEvent','OnClientInvoke','OnServerInvoke',
  'Tag','Tags','GetTag','SetTag','RemoveTag',
  'GetTagged','HasTag','AddTag',
  'GetPlayers','GetUserIdFromCharacter','GetCharacterFromUserId','GetNameFromUserId',
  'PlayerAdded','PlayerRemoving','CharacterAdded','CharacterRemoving',
  'HttpGet','HttpPost','JSONEncode','JSONDecode','RequestAsync','GetAsync','PostAsync',
  'insert','remove','concat','sort','pack','unpack','move','find',
  'sub','len','upper','lower','match','format','rep','reverse','byte','char',
  'gmatch','gsub','split',
  'abs','floor','ceil','round','sqrt','pow','sin','cos','tan','atan','atan2',
  'random','randomseed','max','min','huge','pi','exp','log','fmod','modf','clamp',
  'GetService','FindService',
  'SetPrimaryPartCFrame','MoveTo','MoveToFinished',
]);

export function obfuscateApiAccess(
  code: string,
  pack: ConstantPack,
  rng: () => number,
): string {
  for (const name of ROBLOX_API_NAMES) {
    if (!pack.indexMap.has(name)) {
      const key = 1 + Math.floor(rng() * 253);
      const bytes = encryptBytes(name, pack.method, key);
      pack.entries.push({ bytes, key, method: pack.method });
      pack.indexMap.set(name, pack.entries.length);
    }
  }

  // PASS 1 – Colon methods
  code = code.replace(
    /([A-Za-z_][A-Za-z0-9_]*):([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,
    (full, obj, method) => {
      if (!ROBLOX_API_NAMES.has(method)) return full;
      const idx = pack.indexMap.get(method)!;
      const entry = pack.entries[idx - 1]!;
      return `${obj}[${pack.decoderName}(${pack.tableName}[${idx}],${entry.key})](${obj}, `;
    },
  );

  // PASS 2 – Dot properties
  code = code.replace(
    /([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)/g,
    (full, obj, prop) => {
      if (!ROBLOX_API_NAMES.has(prop)) return full;
      const idx = pack.indexMap.get(prop)!;
      const entry = pack.entries[idx - 1]!;
      return `${obj}[${pack.decoderName}(${pack.tableName}[${idx}],${entry.key})]`;
    },
  );

  return code;
}

// ─────────────────────────────────────────────────────────────────────────────
// 14. MAIN OBFUSCATE FUNCTION
// ─────────────────────────────────────────────────────────────────────────────

export function obfuscate(source: string, options: ObfuscateOptions = {}): string {
  const opts: Required<ObfuscateOptions> = {
    renameIdentifiers:  true,
    encryptStrings:     true,
    obfuscateNumbers:   true,
    constantPacking:    true,
    injectJunk:         true,
    opaquePredicate:    true,
    fakeStateMachines:  true,
    flattenControlFlow: true,
    obfuscateApiCalls:  true,
    decoyPools:         true,
    ...options,
  };

  const rng = createRng((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const globalNamePool = new Set<string>();

  let src = source;
  if (opts.flattenControlFlow) {
    src = applyCFF(src, rng, globalNamePool);
  }

  const tokens = tokenize(src);

  let renameMap = new Map<string, string>();
  if (opts.renameIdentifiers) {
    const renameable = collectRenameableIdentifiers(tokens);
    renameMap = buildRenameMap(renameable, rng);
    for (const v of renameMap.values()) globalNamePool.add(v);
  }

  const allStringTokenValues: string[] = [];
  if (opts.encryptStrings) {
    for (const tok of tokens) {
      if (tok.type === 'string') allStringTokenValues.push(tok.value);
    }
  }

  let pack: ConstantPack | null = null;
  let inlineDecoderName = '';
  let inlineMethod: StringMethod = 'xor';
  let inlineDecoderCode = '';

  if (opts.encryptStrings && opts.constantPacking && allStringTokenValues.length > 0) {
    pack = buildConstantPack(allStringTokenValues, rng, globalNamePool, true);
    for (const v of [pack.tableName, pack.decoderName]) globalNamePool.add(v);
  } else if (opts.encryptStrings) {
    inlineDecoderName = makeConfusableName(rng, globalNamePool);
    globalNamePool.add(inlineDecoderName);
    inlineMethod = (['xor', 'add', 'flip'] as StringMethod[])[Math.floor(rng() * 3)]!;
    inlineDecoderCode = buildDecoder(inlineDecoderName, inlineMethod, rng);
  }

  let output = '';
  let usedStringEncryption = false;

  for (const tok of tokens) {
    if (tok.type === 'comment') continue;

    if (tok.type === 'string') {
      if (opts.encryptStrings) {
        usedStringEncryption = true;
        if (pack) {
          const idx = pack.indexMap.get(tok.value)!;
          const entry = pack.entries[idx - 1]!;
          output += `${pack.decoderName}(${pack.tableName}[${idx}],${entry.key})`;
        } else {
          const inner = resolveLuaEscapes(tok.value.slice(1, -1));
          const key = 1 + Math.floor(rng() * 253);
          const bytes = encryptBytes(inner, inlineMethod, key);
          output += `${inlineDecoderName}({${bytes.join(',')}},${key})`;
        }
      } else {
        output += tok.value;
      }
      continue;
    }

    if (tok.type === 'longstring') { output += tok.value; continue; }

    if (tok.type === 'number') {
      output += opts.obfuscateNumbers ? obfuscateNumberToken(tok.value, rng) : tok.value;
      continue;
    }

    if (tok.type === 'identifier') {
      output += (opts.renameIdentifiers && renameMap.has(tok.value))
        ? renameMap.get(tok.value)!
        : tok.value;
      continue;
    }

    output += tok.value;
  }

  output = output.replace(/\n{3,}/g, '\n\n');

  if (opts.obfuscateApiCalls && pack) {
    output = obfuscateApiAccess(output, pack, rng);
  }

  if (opts.injectJunk) {
    output = injectJunk(output, rng, globalNamePool);
  }

  if (opts.fakeStateMachines) {
    output = addFakeCffBlocks(output, rng, globalNamePool);
  }

  let header = '-- Obfuscated with LuarGuard V2 Enhanced\n';

  if (usedStringEncryption) {
    if (pack) {
      header += renderConstantPack(pack) + '\n';
    } else {
      header += inlineDecoderCode + '\n';
    }
  }

  if (opts.decoyPools) {
    header += buildDecoyPool(rng, globalNamePool);
  }

  return header + output;
}
