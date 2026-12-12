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
    float softWave = sin(p.x * 0.71 + p.y * 2.17 - riverTime * 0.79);
    float smallWave = sin(p.x * 1.51 - p.y * 4.09 + riverTime * 1.31 + softWave * 0.43);
    float farFade = float(1) - smoothstep(27.5, 85.5, length(vRiverEye));
    float surfaceWave = (softWave * 0.13 + smallWave * 0.07) * farFade;
    float grazing = float(1) - abs(normalize(vRiverEye).y);
    vec3 water = mix(vec3(0.016, 0.030, 0.027), vec3(0.038, 0.067, 0.057),
                     0.35 + grazing * 0.27 + surfaceWave);

    // Break the soft light streaks both along and across the water.
    float across = abs(p.x - riverAcrossX.x) / riverAcrossX.y;
    float bankLight = smoothstep(0.04, 0.96, across);
    float lanterns = 0.55 + 0.28 * sin(p.y * 0.22 + p.x * 0.08)
                          + 0.17 * sin(p.y * 0.39 - p.x * 0.13);
    float crest = softWave * 0.61 + smallWave * 0.39;
    float gleam = smoothstep(0.54, 0.98, crest) * farFade;
    water = water + vec3(0.135, 0.090, 0.043) * gleam * bankLight * lanterns;
    riverColor = vec4(water, float(1));
}
