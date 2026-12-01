import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import esbuild from 'esbuild';
import { gzipSync, gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodeBase91, decodeBase91 } from '../src/shared/Base91.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const pkgMeta = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const BUILD_VERSION = pkgMeta.version || '2.4.0';

console.log(`[BUILD] Bundling Jet Rush v${BUILD_VERSION} for Arvan Cloud Edge Computing...`);

// 1. Read Client Modules in dependency order (server-only SimulationCore omitted; client uses lightweight ReplayRecorder)
const clientFiles = [
    'src/client/config/constants.js',
    'src/client/config/patterns.js',
    'src/client/config/difficulty.js',
    'src/client/engine/PRNG.js',
    'src/client/engine/Vector2.js',
    'src/client/engine/Collision.js',
    'src/shared/GameplayDefinitions.js',
    'src/shared/ReplayRecorder.js',
    'src/shared/CosmeticCatalog.js',
    'src/client/engine/Storage.js',
    'src/client/i18n/localeStorage.js',
    'src/client/i18n/formatters.js',
    'src/client/i18n/translations.js',
    'src/client/i18n/I18n.js',
    'src/client/engine/InputManager.js',
    'src/client/audio/AudioAssets.js',
    'src/client/audio/AudioSettings.js',
    'src/client/audio/SoundRegistry.js',
    'src/client/audio/MusicController.js',
    'src/client/audio/AudioManager.js',
    'src/client/assets/VisualAssetData.js',
    'src/client/assets/LegacyAtlasData.js',
    'src/client/engine/SpriteManager.js',
    'src/client/engine/RenderHelpers.js',
    'src/client/engine/CosmeticRenderer.js',
    'src/client/engine/ParticleSystem.js',
    'src/client/systems/WeaponRegistry.js',
    'src/client/entities/Player.js',
    'src/client/entities/Zapper.js',
    'src/client/entities/Missile.js',
    'src/client/entities/Laser.js',
    'src/client/entities/Coin.js',
    'src/client/entities/Projectile.js',
    'src/client/entities/Scientist.js',
    'src/client/entities/ParallaxWorld.js',
    'src/client/systems/SpawnValidator.js',
    'src/client/systems/SpawnDirector.js',
    'src/client/systems/powerups/PowerUpRegistry.js',
    'src/client/systems/powerups/PowerUpPickup.js',
    'src/client/systems/powerups/PowerUpSpawner.js',
    'src/client/systems/powerups/PowerUpBehaviors.js',
    'src/client/systems/powerups/PowerUpManager.js',
    'src/client/systems/vehicles/VehicleRegistry.js',
    'src/client/systems/vehicles/VehiclePickup.js',
    'src/client/systems/vehicles/VehicleSpawner.js',
    'src/client/systems/vehicles/VehicleBase.js',
    'src/client/systems/vehicles/VehiclePhysics.js',
    'src/client/systems/vehicles/VehicleCollision.js',
    'src/client/systems/vehicles/VehicleRenderer.js',
    'src/client/systems/vehicles/VehicleImplementations.js',
    'src/client/systems/vehicles/VehicleManager.js',
    'src/client/systems/ProjectileManager.js',
    'src/client/systems/ScientistManager.js',
    'src/client/systems/IntroSequence.js',
    'src/client/ui/IconRenderer.js',
    'src/client/ui/OnboardingOverlay.js',
    'src/client/ui/PromoOverlay.js',
    'src/client/ui/ShopScreen.js',
    'src/client/ui/Screens.js',
    'src/client/systems/GameSession.js',
    'src/client/game.js'
];

function stripModuleSyntax(content) {
    // Multi-line and single-line imports
    content = content.replace(/import\s*\{[\s\S]*?\}\s*from\s*['"].*?['"];?\r?\n?/g, '');
    content = content.replace(/^import\s+.*?from\s+['"].*?['"];?\r?\n?/gm, '');
    content = content.replace(/^import\s+['"].*?['"];?\r?\n?/gm, '');
    
    // Exports
    content = content.replace(/^export\s+(async\s+)?(const|let|var|function|class)\s+/gm, '$1$2 ');
    content = content.replace(/export\s*\{[\s\S]*?\};?\r?\n?/g, '');
    content = content.replace(/^export\s+default\s+/gm, '');
    return content;
}

const SKIP_COMPACT_FILES = new Set([
    'src/client/audio/AudioAssets.js',
    'src/client/assets/VisualAssetData.js',
    'src/client/assets/LegacyAtlasData.js',
    'src/server/brandAssets.js'
]);

/**
 * Lossless comment & indentation compactor for ES6/JS modules.
 * Preserves string literals, template literals, and regex literals verbatim
 * while removing // comments, /* ... * / comments, leading whitespace, and blank lines.
 */
function compactJsSource(src) {
    let out = '';
    const n = src.length;
    let i = 0;
    let state = 'code'; // code | sq | dq | tpl | line_comment | block_comment | regex
    let lastNonSpace = '';
    let lastIdent = '';
    let tplExprDepth = [];

    const isIdentChar = ch => /[a-zA-Z0-9_$]/.test(ch);
    const regexAllowedAfter = ch => !ch || '([=,:;!&|?{}~^+-*%<>'.includes(ch) ||
        lastIdent === 'return' || lastIdent === 'throw' || lastIdent === 'case' ||
        lastIdent === 'typeof' || lastIdent === 'void' || lastIdent === 'delete' ||
        lastIdent === 'else' || lastIdent === 'in' || lastIdent === 'of' || lastIdent === 'yield' || lastIdent === 'await';

    while (i < n) {
        const ch = src[i];
        const next = i + 1 < n ? src[i + 1] : '';

        if (state === 'line_comment') {
            if (ch === '\n') {
                out += '\n';
                state = 'code';
            }
            i++;
            continue;
        }
        if (state === 'block_comment') {
            if (ch === '*' && next === '/') {
                out += ' ';
                state = 'code';
                i += 2;
            } else {
                if (ch === '\n') out += '\n';
                i++;
            }
            continue;
        }
        if (state === 'sq' || state === 'dq') {
            const quote = state === 'sq' ? "'" : '"';
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += src[i + 1];
                i += 2;
                continue;
            }
            if (ch === quote) {
                state = 'code';
                lastNonSpace = quote;
                lastIdent = '';
            }
            i++;
            continue;
        }
        if (state === 'regex') {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += src[i + 1];
                i += 2;
                continue;
            }
            if (ch === '[') {
                i++;
                while (i < n && src[i] !== ']') {
                    out += src[i];
                    if (src[i] === '\\' && i + 1 < n) {
                        out += src[i + 1];
                        i += 2;
                    } else {
                        i++;
                    }
                }
                if (i < n) { out += src[i]; i++; }
                continue;
            }
            if (ch === '/') {
                state = 'code';
                lastNonSpace = '/';
                lastIdent = '';
            }
            i++;
            continue;
        }
        if (state === 'tpl') {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += src[i + 1];
                i += 2;
                continue;
            }
            if (ch === '$' && next === '{') {
                out += '{';
                tplExprDepth.push(0);
                state = 'code';
                lastNonSpace = '{';
                lastIdent = '';
                i += 2;
                continue;
            }
            if (ch === '`') {
                state = 'code';
                lastNonSpace = '`';
                lastIdent = '';
            }
            i++;
            continue;
        }

        // state === 'code'
        if (ch === '/' && next === '/') {
            state = 'line_comment';
            i += 2;
            continue;
        }
        if (ch === '/' && next === '*') {
            state = 'block_comment';
            i += 2;
            continue;
        }
        if (ch === "'") {
            state = 'sq';
            out += ch;
            i++;
            continue;
        }
        if (ch === '"') {
            state = 'dq';
            out += ch;
            i++;
            continue;
        }
        if (ch === '`') {
            state = 'tpl';
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && regexAllowedAfter(lastNonSpace)) {
            state = 'regex';
            out += ch;
            i++;
            continue;
        }
        if (tplExprDepth.length > 0) {
            if (ch === '{') {
                tplExprDepth[tplExprDepth.length - 1]++;
            } else if (ch === '}') {
                if (tplExprDepth[tplExprDepth.length - 1] === 0) {
                    tplExprDepth.pop();
                    state = 'tpl';
                    out += ch;
                    i++;
                    continue;
                } else {
                    tplExprDepth[tplExprDepth.length - 1]--;
                }
            }
        }

        if (ch === ' ' || ch === '\t') {
            while (i + 1 < n && (src[i + 1] === ' ' || src[i + 1] === '\t')) i++;
            const nextNonWs = i + 1 < n ? src[i + 1] : '';
            const prevCh = out.length > 0 ? out[out.length - 1] : '';
            if (prevCh === '\n' || nextNonWs === '\n' || nextNonWs === '\r' || nextNonWs === '') {
                i++;
                continue;
            }
            const safeAfter = '({[,;:=?&|<>!*';
            const safeBefore = ')}],;:=?&|<>';
            if ((safeAfter.includes(prevCh) && nextNonWs !== '/' && nextNonWs !== '+' && nextNonWs !== '-') ||
                (safeBefore.includes(nextNonWs) && prevCh !== '+' && prevCh !== '-' && prevCh !== '/')) {
                i++;
                continue;
            }
            if ((prevCh === ')' || prevCh === ']') && (nextNonWs === '{' || nextNonWs === '.')) {
                i++;
                continue;
            }
            if ((lastIdent === 'if' || lastIdent === 'for' || lastIdent === 'while' || lastIdent === 'switch' || lastIdent === 'catch') && nextNonWs === '(') {
                i++;
                continue;
            }
            if (lastIdent === 'else' && nextNonWs === '{') {
                i++;
                continue;
            }
            if (prevCh === '}' && (nextNonWs === 'e' || nextNonWs === 'c' || nextNonWs === 'f') &&
                (src.startsWith('else', i + 1) || src.startsWith('catch', i + 1) || src.startsWith('finally', i + 1))) {
                i++;
                continue;
            }
            if ((prevCh === '+' || prevCh === '-') && nextNonWs !== '+' && nextNonWs !== '-' && nextNonWs !== '=') {
                i++;
                continue;
            }
            if ((nextNonWs === '+' || nextNonWs === '-' || nextNonWs === '*') && prevCh !== '+' && prevCh !== '-' && prevCh !== '/' && prevCh !== '*') {
                i++;
                continue;
            }
            out += ' ';
            i++;
            continue;
        }

        out += ch;
        if (!/\s/.test(ch)) {
            lastNonSpace = ch;
            if (isIdentChar(ch)) {
                let j = i;
                while (j > 0 && isIdentChar(src[j - 1])) j--;
                lastIdent = src.slice(j, i + 1);
            } else {
                lastIdent = '';
            }
        }
        i++;
    }

    // Trim leading/trailing whitespace per line, collapse empty lines, and join lines where ASI cannot trigger
    const lines = out
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0);
    let joined = '';
    for (let k = 0; k < lines.length; k++) {
        const ln = lines[k];
        if (k === 0) {
            joined = ln;
            continue;
        }
        const prevEnd = joined[joined.length - 1];
        const nextStart = ln[0];
        const isUnsafePrevIdent = /(?:^|[^a-zA-Z0-9_$])(return|throw|break|continue|yield)$/.test(joined);
        // Safe to omit newline when ASI is impossible
        const safeJoin = !isUnsafePrevIdent && !ln.startsWith('//') && (
            prevEnd === ';' || prevEnd === '{' || prevEnd === ',' || prevEnd === '(' || prevEnd === '[' ||
            prevEnd === '?' || prevEnd === ':' || prevEnd === '&' || prevEnd === '|' || prevEnd === '=' ||
            ln === '}' || ln === '};' || ln === '},' || ln === '});' || ln === ']);' || ln === ')' || ln === ');' ||
            ln.startsWith('else') || ln.startsWith('catch') || ln.startsWith('finally') ||
            nextStart === '.' || nextStart === '?' || nextStart === ':' || ln.startsWith('&&') || ln.startsWith('||')
        );
        if (safeJoin) {
            if (prevEnd === ';' && nextStart === '}') {
                joined = joined.slice(0, -1) + ln;
            } else {
                joined += ln;
            }
        } else {
            joined += '\n' + ln;
        }
    }
    return joined;
}

const audioAssetsMod = await import(pathToFileURL(path.join(rootDir, 'src/client/audio/AudioAssets.js')).href);
const visualAssetsMod = await import(pathToFileURL(path.join(rootDir, 'src/client/assets/VisualAssetData.js')).href);
const legacyAssetsMod = await import(pathToFileURL(path.join(rootDir, 'src/client/assets/LegacyAtlasData.js')).href);
const brandAssetsMod = await import(pathToFileURL(path.join(rootDir, 'src/server/brandAssets.js')).href);

const EDGE_AUDIO_URLS_STUB = {};
for (const audioKey of Object.keys(audioAssetsMod.AUDIO_ASSET_MANIFEST || {})) {
    EDGE_AUDIO_URLS_STUB[audioKey] = `/assets/audio/${audioKey}.ogg?v=${BUILD_VERSION}`;
}

let clientCode = '';
let edgeClientCode = '';

for (const relPath of clientFiles) {
    const fullPath = path.join(rootDir, relPath);
    let content = fs.readFileSync(fullPath, 'utf8');
    content = stripModuleSyntax(content);
    if (relPath === 'src/client/systems/SpawnDirector.js') {
        content = content.replace(/this\.recordDebugMarker\([^\n]*\);/g, '');
    }
    if (relPath === 'src/client/systems/GameSession.js') {
        // Production build strips verbose debug-overlay geometry renderer (DEBUG_GEOMETRY is false in production)
        const dbgIdx = content.indexOf('    renderDebugDiagnostics(ctx) {');
        if (dbgIdx > 0) {
            content = content.slice(0, dbgIdx) + '    renderDebugDiagnostics() {}\n}\n';
        }
    }

    // Build Edge client variant pointing binary assets to immutable cacheable /assets/* routes
    let edgeVariant = content;
    if (relPath === 'src/client/audio/AudioAssets.js') {
        edgeVariant = [
            `const AUDIO_ENGINE_ORIGIN=${JSON.stringify(audioAssetsMod.AUDIO_ENGINE_ORIGIN || 'restored_v191_ogg')};`,
            `const AUDIO_ASSET_MANIFEST={};`,
            `const AUDIO_ASSET_URLS=Object.freeze(${JSON.stringify(EDGE_AUDIO_URLS_STUB)});`,
            `const AUDIO_LOOP_METADATA=${JSON.stringify(audioAssetsMod.AUDIO_LOOP_METADATA || {})};`,
            `function decodeBase64ToArrayBuffer(b64){const bin=atob(b64);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return bytes.buffer;}`
        ].join('\n');
    } else if (relPath === 'src/client/assets/VisualAssetData.js') {
        edgeVariant = [
            `const VISUAL_ATLAS_META=${JSON.stringify(visualAssetsMod.VISUAL_ATLAS_META)};`,
            `const VISUAL_ASSET_DATA={spritesAtlas:'/assets/sprites-atlas.webp?v=${BUILD_VERSION}',logoLong:'/assets/logo-long.webp?v=${BUILD_VERSION}',heroBanner:'/og-image.webp?v=${BUILD_VERSION}',favicon32:'/favicon-32x32.png?v=${BUILD_VERSION}'};`
        ].join('\n');
    } else if (relPath === 'src/client/assets/LegacyAtlasData.js') {
        edgeVariant = [
            `const LEGACY_ATLAS_META=${JSON.stringify(legacyAssetsMod.LEGACY_ATLAS_META)};`,
            `const LEGACY_ATLAS_DATA_URI='/assets/legacy-atlas.webp?v=${BUILD_VERSION}';`
        ].join('\n');
    }

    if (!SKIP_COMPACT_FILES.has(relPath)) {
        content = compactJsSource(content);
        edgeVariant = compactJsSource(edgeVariant);
    } else {
        content = content
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(l => l.length > 0 && !l.startsWith('//'))
            .join('\n');
    }
    clientCode += '\n' + content;
    edgeClientCode += '\n' + edgeVariant;
}

// Add bootstrap initializer
const bootstrapSnippet = `
function initJetRush(){const canvas=document.getElementById('gameCanvas');if(canvas){const game=new Game(canvas);game.start()}}
if(typeof document!=='undefined'&&document.readyState==='loading'){window.addEventListener('DOMContentLoaded',initJetRush)}else{initJetRush()}
`;
clientCode += bootstrapSnippet;
edgeClientCode += bootstrapSnippet;

// Wrap in IIFE
const wrappedClientJs = `(function(){\n${clientCode}\n})();`;
const wrappedEdgeClientJs = `(function(){\n${edgeClientCode}\n})();`;

// Strictly validate BOTH standalone & Edge client JS, minify Edge client JS cleanly, and re-verify
const minifiedEdgeClientJs = esbuild.transformSync(wrappedEdgeClientJs, {
    minify: true,
    target: 'es2022',
    legalComments: 'none'
}).code;
for (const [label, jsCode] of [['standalone client', wrappedClientJs], ['Edge client', wrappedEdgeClientJs], ['Edge client minified', minifiedEdgeClientJs]]) {
    try {
        vm.compileFunction(jsCode, [], { filename: `${label}.js` });
    } catch (syntaxErr) {
        console.error(`[BUILD FATAL] ${label} JavaScript Syntax Error detected:`);
        console.error(syntaxErr.stack || syntaxErr.message);
        process.exit(1);
    }
}
console.log('[BUILD] Client JavaScript bundles compiled, minified, and verified cleanly.');

// Verify no server-side signing secret or D1 credential leaked into either client bundle
const FORBIDDEN_CLIENT_TOKENS = [
    'arvan_jet_rush_sec_',
    'ARVAN_EDGE_SECRET',
    'CF_D1_API_TOKEN',
    'CF_ACCOUNT_ID',
    'CF_DATABASE_ID',
    'api.cloudflare.com',
    '/api/edge-runtime-audit',
    'ARVAN_AI_API_KEY',
    'ARVAN_AI_GATEWAY_URL',
    'api.arvancloudai.ir',
    'ai_generation_ledger',
    'DeepSeek-V4.1-Flash',
    'PROMO_ADMIN_SECRET',
    'PROMO_CODE_PEPPER'
];
for (const tok of FORBIDDEN_CLIENT_TOKENS) {
    if (wrappedClientJs.includes(tok) || minifiedEdgeClientJs.includes(tok)) {
        console.error(`[BUILD FATAL] Sensitive server token "${tok}" detected in client bundle!`);
        process.exit(1);
    }
}

// 2. Read Server Modules: shared simulation + Base91 + stripped brandAssets + D1 adapter + security + database + AI challenges + worker
const serverFiles = [
    'src/client/config/constants.js',
    'src/client/config/patterns.js',
    'src/client/config/difficulty.js',
    'src/client/engine/PRNG.js',
    'src/client/engine/Collision.js',
    'src/shared/Base91.js',
    'src/shared/GameplayDefinitions.js',
    'src/shared/ReplayRecorder.js',
    'src/shared/SimulationCore.js',
    'src/shared/CosmeticCatalog.js',
    'src/server/brandAssets.js',
    'src/server/database/D1Error.js',
    'src/server/database/DatabaseConfig.js',
    'src/server/database/D1Client.js',
    'src/server/database/D1Repository.js',
    'src/server/security.js',
    'src/server/economy/EconomyRepository.js',
    'src/server/economy/PromoRepository.js',
    'src/server/database.js',
    'src/server/challenges/ChallengeFallback.js',
    'src/server/challenges/ChallengeValidator.js',
    'src/server/challenges/AIUsageTracker.js',
    'src/server/challenges/ChallengeGenerator.js',
    'src/server/challenges/ChallengeRepository.js',
    'src/server/challenges/DailyChallengeService.js',
    'src/server/worker.js'
];

let serverCode = '';
for (const relPath of serverFiles) {
    const fullPath = path.join(rootDir, relPath);
    let content = fs.readFileSync(fullPath, 'utf8');
    content = stripModuleSyntax(content);
    if (relPath === 'src/shared/CosmeticCatalog.js') {
        // Server never reads client-only rendering palettes (.visual); strip them cleanly from server copy
        content = content.replace(/,\s*visual\s*:\s*\{[^{}]*\}/g, '');
    }
    if (relPath === 'src/server/brandAssets.js') {
        // Binary brand routes are served from unified EDGE_BINARY_ASSETS (Base91); keep only WEB_MANIFEST_JSON
        const manIdx = content.indexOf('const WEB_MANIFEST_JSON');
        content = 'const EDGE_BRAND_ASSETS=null;\n' + (manIdx >= 0 ? content.slice(manIdx) : '');
    }
    if (relPath === 'src/server/worker.js') {
        content = content.replace(/<style>([\s\S]*?)<\/style>/, (_, css) => '<style>' + css.replace(/\s+/g, ' ').replace(/\s*([{}:;,])\s*/g, '$1').trim() + '</style>');
    }
    if (
        relPath === 'src/server/database/D1Repository.js' ||
        relPath === 'src/server/economy/EconomyRepository.js' ||
        relPath === 'src/server/economy/PromoRepository.js' ||
        relPath === 'src/server/challenges/ChallengeRepository.js'
    ) {
        // Collapse indentation whitespace inside static SQL template literals (all queries use ? params)
        content = content.replace(/`(\s*(?:SELECT|INSERT|UPDATE|DELETE|WITH)\b[^`$]+)`/g, (_, sql) => '`' + sql.replace(/\s+/g, ' ').trim() + '`');
    }
    if (!SKIP_COMPACT_FILES.has(relPath)) {
        content = compactJsSource(content);
    } else {
        content = content
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(l => l.length > 0 && !l.startsWith('//'))
            .join('\n');
    }
    serverCode += '\n' + content;
}

// 3. Compress Edge Client JS (gzip level 9 + Base91) & Pack Unified Binary Assets (Base91)
function encodeBinaryVerified(buf) {
    const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    const b91 = encodeBase91(raw);
    const back = Buffer.from(decodeBase91(b91));
    if (Buffer.compare(raw, back) !== 0) {
        console.error(`[BUILD FATAL] Base91 round-trip verification failed (len=${raw.length})`);
        process.exit(1);
    }
    return b91;
}

const gzClientBuf = gzipSync(Buffer.from(minifiedEdgeClientJs, 'utf8'), { level: 9 });
const gzClientB91 = encodeBinaryVerified(gzClientBuf);
const roundTripJs = gunzipSync(Buffer.from(decodeBase91(gzClientB91))).toString('utf8');
if (roundTripJs !== minifiedEdgeClientJs) {
    console.error('[BUILD FATAL] Gzip+Base91 Edge client JS round-trip mismatch!');
    process.exit(1);
}
const edgeClientJs = `~GZB91:${gzClientB91}`;

const edgeBinaryEntries = [];
function addBinaryAsset(routePath, contentType, buffer) {
    const b91 = encodeBinaryVerified(buffer);
    edgeBinaryEntries.push(`${JSON.stringify(routePath)}:{contentType:${JSON.stringify(contentType)},b91:\`${b91}\`}`);
}

for (const [key, b64] of Object.entries(audioAssetsMod.AUDIO_ASSET_MANIFEST || {})) {
    addBinaryAsset(`/assets/audio/${key}.ogg`, 'audio/ogg', Buffer.from(b64, 'base64'));
}
addBinaryAsset('/assets/sprites-atlas.webp', 'image/webp', fs.readFileSync(path.join(rootDir, 'src/client/assets/generated/sprites-atlas.webp')));
addBinaryAsset('/assets/logo-long.webp', 'image/webp', fs.readFileSync(path.join(rootDir, 'src/client/assets/generated/logo-long.webp')));
if (legacyAssetsMod.LEGACY_ATLAS_DATA_URI) {
    addBinaryAsset('/assets/legacy-atlas.webp', 'image/webp', Buffer.from(legacyAssetsMod.LEGACY_ATLAS_DATA_URI.split(',', 2)[1], 'base64'));
}
for (const [routePath, meta] of Object.entries(brandAssetsMod.EDGE_BRAND_ASSETS || {})) {
    addBinaryAsset(routePath, meta.contentType, Buffer.from(meta.base64, 'base64'));
}
const edgeBinaryAssetsCode = `const EDGE_BINARY_ASSETS={${edgeBinaryEntries.join(',')}};`;

function encodeTemplateLiteral(str) {
    return '`' + str
        .replace(/\\/g, '\\\\')
        .replace(/`/g, '\\`')
        .replace(/\$\{/g, '\\${') + '`';
}

const wrappedServerCode = `const __EDGE_HANDLE_REQUEST=(()=>{\n${serverCode}\nreturn handleRequest;\n})();`;
const minifiedServerCode = esbuild.transformSync(wrappedServerCode, {
    minify: true,
    target: 'es2022',
    legalComments: 'none'
}).code;

// Assemble complete standalone Edge Worker bundle
// Top-level constants parse once at isolate startup (outside per-request CPU quota)
const standaloneEdgeWorker = `// Jet Rush v${BUILD_VERSION} — Production Arvan Cloud Edge Worker
// Generated: ${new Date().toISOString()}

${edgeBinaryAssetsCode}

${minifiedServerCode}

const INLINED_CLIENT_JS = ${encodeTemplateLiteral(edgeClientJs)};

addEventListener('fetch', event => {
    event.respondWith(
        Promise.resolve()
            .then(() => __EDGE_HANDLE_REQUEST(event.request, INLINED_CLIENT_JS))
            .catch(() => new Response(
                '{"success":false,"error":{"code":"INTERNAL_ERROR","message":"Edge request failed"}}',
                { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
            ))
    );
});
`;

// Strictly validate Edge Worker syntax in BOTH script and strict ES module scopes (matches ArvanCloud Edge V8)
try {
    vm.compileFunction(standaloneEdgeWorker, [], { filename: 'bundle.js' });
    execFileSync(process.execPath, ['--check', '--input-type=module'], {
        input: standaloneEdgeWorker,
        stdio: ['pipe', 'pipe', 'pipe']
    });
    console.log('[BUILD] Edge Worker bundle compiled and verified cleanly (script + strict ESM).');
} catch (workerErr) {
    console.error('[BUILD FATAL] Edge Worker JavaScript Syntax Error detected:');
    console.error((workerErr.stderr && workerErr.stderr.toString()) || workerErr.stack || workerErr.message);
    process.exit(1);
}

// 3. Write outputs
// Root bundle.js for Arvan CLI deploy
fs.writeFileSync(path.join(rootDir, 'bundle.js'), standaloneEdgeWorker, 'utf8');

// Dist directory outputs
if (!fs.existsSync(path.join(rootDir, 'dist'))) {
    fs.mkdirSync(path.join(rootDir, 'dist'));
}
fs.writeFileSync(path.join(rootDir, 'dist/bundle.js'), standaloneEdgeWorker, 'utf8');

// Standalone dist/index.html for direct browser launch & testing
let standaloneFaviconTag = '';
try {
    const fav32Path = path.join(rootDir, 'src/client/assets/generated/favicon-32x32.png');
    if (fs.existsSync(fav32Path)) {
        const favB64 = fs.readFileSync(fav32Path).toString('base64');
        standaloneFaviconTag = `\n    <link rel="icon" type="image/png" sizes="32x32" href="data:image/png;base64,${favB64}">`;
    }
} catch (e) {}

const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="theme-color" content="#10141c">${standaloneFaviconTag}
    <title>Jet Rush — Arvan Edge Edition</title>
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; touch-action: none; }
        html, body { width: 100%; height: 100dvh; min-height: 100svh; overflow: hidden; background: #0a0d14; padding-bottom: env(safe-area-inset-bottom, 0px); display: flex; align-items: center; justify-content: center; font-family: "Vazirmatn", "Vazir", "Tahoma", "Noto Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        canvas { display: block; width: 100vw; height: 100dvh; object-fit: contain; }
        #jr-onboarding-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(6, 10, 18, 0.86); backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; padding: 16px; }
        .jr-onboard-card { width: 100%; max-width: 420px; background: linear-gradient(180deg, #162033 0%, #0d1422 100%); border: 1px solid #2b4166; border-radius: 14px; padding: 24px 22px; color: #f8fafc; box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65); }
        .jr-onboard-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #00e5ff; background: rgba(0, 229, 255, 0.1); border: 1px solid rgba(0, 229, 255, 0.3); padding: 4px 10px; border-radius: 999px; margin-bottom: 12px; }
        .jr-onboard-title { font-size: 20px; font-weight: 800; margin-bottom: 8px; color: #ffffff; }
        .jr-onboard-subtitle { font-size: 13px; line-height: 1.6; color: #cbd5e1; margin-bottom: 18px; }
        .jr-onboard-label { display: block; font-size: 12px; font-weight: 700; color: #94a3b8; margin-bottom: 6px; }
        .jr-onboard-input-wrap { position: relative; display: flex; align-items: center; }
        .jr-onboard-input { width: 100%; padding: 12px 52px 12px 14px; background: #09101c; border: 1.5px solid #334155; border-radius: 9px; color: #ffffff; font-size: 15px; font-family: inherit; outline: none; user-select: text; -webkit-user-select: text; touch-action: auto; }
        .jr-onboard-input:focus { border-color: #00e5ff; box-shadow: 0 0 0 3px rgba(0, 229, 255, 0.16); }
        .jr-onboard-count { position: absolute; inset-inline-end: 12px; font-size: 11px; color: #64748b; pointer-events: none; }
        .jr-onboard-error { min-height: 20px; font-size: 12px; color: #f87171; margin: 8px 0 12px; }
        .jr-onboard-submit { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 13px 16px; border: none; border-radius: 10px; cursor: pointer; background: linear-gradient(180deg, #2eeeff 0%, #00a8d6 100%); color: #05101a; font-size: 14px; font-weight: 800; font-family: inherit; }
        .jr-onboard-submit:disabled { opacity: 0.65; cursor: wait; }
        .jr-onboard-notice { margin-top: 16px; padding-top: 12px; border-top: 1px solid rgba(148, 163, 184, 0.16); display: flex; align-items: flex-start; gap: 8px; font-size: 11.5px; line-height: 1.55; color: #94a3b8; }
        #jr-promo-overlay { position: fixed; inset: 0; z-index: 10000; background: rgba(6, 10, 18, 0.84); backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; padding: 16px; }
        .jr-promo-card { border-color: #ff477e; }
        .jr-promo-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
        .jr-promo-badge { margin-bottom: 0; color: #ffd54f; background: rgba(255, 71, 126, 0.16); border-color: rgba(255, 71, 126, 0.5); }
        .jr-promo-close-x { background: transparent; border: 1px solid #334155; color: #cbd5e1; width: 30px; height: 30px; border-radius: 8px; font-size: 18px; line-height: 1; cursor: pointer; }
        .jr-promo-input { padding: 12px 14px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.08em; text-transform: uppercase; text-align: center; font-weight: 700; }
        .jr-promo-status { min-height: 22px; font-size: 13px; font-weight: 700; margin: 10px 0 12px; text-align: center; }
        .jr-promo-error { color: #f87171; }
        .jr-promo-success { color: #34d399; font-size: 15px; }
        .jr-promo-actions { display: flex; gap: 10px; }
        .jr-promo-submit { flex: 1; background: linear-gradient(180deg, #ffd54f 0%, #e69500 100%); color: #0c0a04; }
        .jr-promo-cancel { padding: 12px 16px; border-radius: 10px; border: 1px solid #334155; background: #141e31; color: #cbd5e1; font-size: 13px; font-weight: 700; font-family: inherit; cursor: pointer; }
    </style>
</head>
<body>
    <canvas id="gameCanvas"></canvas>
    <script>
${wrappedClientJs}
    </script>
</body>
</html>`;

fs.writeFileSync(path.join(rootDir, 'dist/index.html'), standaloneHtml, 'utf8');

const bundleSizeKb = (Buffer.byteLength(standaloneEdgeWorker, 'utf8') / 1024).toFixed(2);
const htmlSizeKb = (Buffer.byteLength(standaloneHtml, 'utf8') / 1024).toFixed(2);

console.log(`[BUILD SUCCESS] bundle.js (${bundleSizeKb} KB) and dist/index.html (${htmlSizeKb} KB) built cleanly.`);
