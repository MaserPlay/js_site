// ShaderPrecompiler v0.2 build step developed with ChatGPT assistance.
// node scripts/build-city-river-shader.mjs path/to/ShaderPrecompiler.exe
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const executable = process.argv[2];
if (!executable || process.argv.length !== 3) {
    throw new Error('Usage: node scripts/build-city-river-shader.mjs <ShaderPrecompiler executable>');
}

const input = new URL('../content/3dPortfolio/shaders/river-water.frag.c', import.meta.url);
const output = new URL('../content/3dPortfolio/shaders/river-water.generated.mts', import.meta.url);
const result = spawnSync(resolve(executable), ['-stdin', '-stdout', '-ol', 'GLES', '-st', 'FRAGMENT',
    '-ct', 'GLSLANG', '-nomini'], { input: readFileSync(input), encoding: 'utf8', timeout: 10000, windowsHide: true });
if (result.error) throw result.error;

const shader = result.stdout.replaceAll('\r\n', '\n');
const prefix = '#version 300 es\nprecision mediump float;';
if (result.status !== 0 || result.stderr.trim() || !shader.startsWith(prefix + '\n') ||
    /\b(?:ERROR|WARNING|FATAL):/.test(shader)) {
    throw new Error(`ShaderPrecompiler rejected river-water.frag.c (exit ${result.status}):\n${result.stderr}${shader}`);
}

// Three.js writes the version and precision declarations itself. Keep only the shader body.
const body = shader.slice(prefix.length).trim();
if (!body.includes('out vec4 riverColor;') || !body.includes('void main()')) {
    throw new Error('ShaderPrecompiler output does not contain the river shader interface.');
}
writeFileSync(output, '// Generated from river-water.frag.c by ShaderPrecompiler v0.2. Do not edit.\n' +
    `export const riverWaterFragment = ${JSON.stringify(body)};\n`);
