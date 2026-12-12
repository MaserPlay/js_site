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

    // Two crossing directions make broad, broken waves visible from the overview.
    float crossA = sin(p.x * 0.20 + p.y * 0.39 - riverTime * 0.63);
    float crossB = sin(p.x * 0.53 - p.y * 0.17 + crossA * 0.52 + riverTime * 0.39);
    float broadRipple = crossA * crossB;
    float shoulder = sin(p.x * 0.29 + p.y * 0.68 + crossB * 0.73 - riverTime * 0.81);

    // Fade only the small ripples at a distance. City fog handles the broad waves.
    float nearFade = float(1) - smoothstep(24.5, 70.5, length(vRiverEye));
    float fineA = sin(p.x * 0.92 + p.y * 2.43 + crossA * 0.63 - riverTime * 0.91);
    float fineB = sin(p.x * 1.37 - p.y * 2.81 + crossB * 0.61 + riverTime * 0.83);
    float fineRipple = fineA * fineB;
    float grazing = float(1) - abs(normalize(vRiverEye).y);
    float tone = clamp(0.40 + broadRipple * 0.32 + shoulder * 0.11
                        + grazing * 0.14 + fineRipple * 0.095 * nearFade, float(0), float(1));
    vec3 water = mix(vec3(0.021, 0.025, 0.033), vec3(0.041, 0.052, 0.066), tone);

    // Mute and break the warm highlights into patches rather than bright stripes.
    float across = abs(p.x - riverAcrossX.x) / riverAcrossX.y;
    float bankLight = smoothstep(0.04, 0.96, across);
    float warmPatch = smoothstep(0.19, 0.89, broadRipple);
    float flecks = smoothstep(0.17, 0.96, fineRipple);
    float gleam = bankLight * warmPatch * (0.105 + 0.145 * flecks * nearFade);
    water = water + vec3(0.105, 0.075, 0.045) * gleam;
    riverColor = vec4(water, float(1));
}
