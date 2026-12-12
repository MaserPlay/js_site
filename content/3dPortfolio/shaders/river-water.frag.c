// Night river surface for the city, developed with ChatGPT assistance.
// This source is compiled by ShaderPrecompiler v0.2. See scripts/build-city-river-shader.mjs.
//
// All positions are in world metres: the river runs roughly along Z.
// Highlights are an artistic approximation, not reflected copies of the city.
[[__glsl_in]] vec3 vRiverWorld;
[[__glsl_in]] vec3 vRiverEye;
[[__glsl_uniform]] float riverTime;
[[__glsl_uniform]] vec2 riverAcrossX;
[[__glsl_out]] vec4 riverColor;

void main() {
    vec2 p = vec2(vRiverWorld.x, vRiverWorld.z);
    float full = float(1);
    float zero = float(0);

    // Long oblique wave trains advance across the river, about 16 m and 20 m apart.
    vec2 directionA = vec2(0.38, 0.108);
    vec2 directionB = vec2(0.17, zero - 0.27);
    vec2 directionFine = vec2(1.91, 0.77);
    float phaseA = dot(p, directionA) - riverTime * 0.49;
    float phaseB = dot(p, directionB) - riverTime * 0.36;
    float phaseFine = dot(p, directionFine) - riverTime * 0.92;
    float fineFade = full - smoothstep(23.5, 65.5, length(vRiverEye));

    // Height = amp * sin(phase); its XZ derivative is amp * k * cos(phase).
    vec2 slope = directionA * (0.82 * cos(phaseA)) + directionB * (0.42 * cos(phaseB))
                       + directionFine * (0.037 * cos(phaseFine) * fineFade);
    vec3 normal = normalize(vec3(zero - slope.x, full, zero - slope.y));
    vec3 eye = normalize(vRiverEye);
    float facing = clamp(dot(normal, eye), zero, full);
    float fresnel = pow(full - facing, 2.3);

    // A brighter piece of sky lights the side of each passing slope, not the trough.
    vec3 skyDirection = normalize(vec3(0.74, 0.57, 0.36));
    float skyFacing = smoothstep(0.29, 0.79, dot(normal, skyDirection));
    float skyMix = skyFacing * (0.70 + 0.30 * fresnel);
    vec3 water = mix(vec3(0.009, 0.019, 0.043), vec3(0.031, 0.071, 0.140), skyMix);

    float across = abs(p.x - riverAcrossX.x) / riverAcrossX.y;
    float bankLight = smoothstep(0.20, 0.94, across);
    vec3 lampDirection = normalize(vec3(zero - 0.72, 0.36, 0.28));
    vec3 halfway = normalize(lampDirection + eye);
    float lightOnWave = pow(max(dot(normal, halfway), zero), 16.2);
    float breakAlongWave = sin(p.x * 0.12 + p.y * 0.48 - riverTime * 0.14);
    float shortGlints = smoothstep(0.28, 0.96, breakAlongWave);
    water = water + vec3(0.087, 0.049, 0.018) * lightOnWave * bankLight * shortGlints;

    // Only overlapping high crests can carry foam. Break it up and keep it steel-blue.
    float crestHeight = 0.74 * sin(phaseA) + 0.26 * sin(phaseB);
    float highCrest = smoothstep(0.82, 0.98, crestHeight);
    float foamBreak = sin(p.x * 0.29 - p.y * 0.57 - riverTime * 0.24);
    float foam = highCrest * smoothstep(0.16, 0.83, foamBreak) * 0.24;
    water = mix(water, vec3(0.115, 0.153, 0.217), foam);
    riverColor = vec4(water, full);
}
