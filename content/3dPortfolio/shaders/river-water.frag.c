// Astra river shader, integrated with ChatGPT assistance.
// River study: steel-blue sky and broken amber shore lights. World units: metres.
[[__glsl_in]] vec3 vRiverWorld;
[[__glsl_in]] vec3 vRiverEye;
[[__glsl_uniform]] float riverTime;
[[__glsl_uniform]] vec2 riverAcrossX;
[[__glsl_out]] vec4 riverColor;

void main() {
    float full = float(1);
    float zero = float(0);
    float x = vRiverWorld.x - riverAcrossX.x;
    float along = vRiverWorld.z;
    float bank = abs(x) / riverAcrossX.y;
    float rangeEye = length(vRiverEye);
    vec3 eye = normalize(vRiverEye);

    // Advect the entire pattern together. Keep the lamp footprints fixed on the quay.
    float t = riverTime;
    float z = along - t * 0.81;
    float turn = sin(x * 0.47 + z * 0.24 + t * 0.047);
    float eddy = sin(z * 0.72 - x * 0.26 - turn * 1.21);
    float u = x + 0.54 * eddy + 0.25 * sin(x * 1.37 + z * 0.62);
    float v = z + 0.68 * turn + 0.23 * sin(x * 1.17 - z * 0.38 + eddy);
    // Slow, downstream-moving wavelength and amplitude changes, not frame noise.
    float stretch = sin(x * 0.093 + z * 0.117 + 0.72 * sin(x * 0.23 - z * 0.058));
    float a = v * 1.36 + u * 0.29 - t * 0.088 + stretch * 1.37;
    float b = v * 2.71 - u * 0.83 + eddy * 0.75 + t * 0.15 - stretch * 0.84;
    float c = z * 4.93 + x * 1.84 + 1.64 * sin(u * 1.36 - v * 0.91) - t * 0.29;
    float d = z * 8.29 - u * 2.53 + 1.15 * sin(x * 2.53 + z * 1.72) + t * 0.31;
    float roughZone = 0.54 + 0.19 * turn + 0.16 * eddy + 0.14 * stretch;
    float middle = full - smoothstep(25.5, 76.5, rangeEye);
    float fine = full - smoothstep(6.5, 26.5, rangeEye);
    float detail = sin(x * 5.13 + z * 16.8 + 1.43 * sin(c)) + 0.58 * sin(u * 8.11 - z * 24.7 + 1.53 * cos(d));
    float cap = cos(c) * (0.32 + roughZone * 0.68) + middle * 0.72 * sin(d) + fine * 0.43 * detail;
    // Sub-metre cross ripples fracture the soft crests when viewed at a grazing angle.
    float grain = sin(17.31 * x + 7.24 * z + 1.53 * sin(d) + t * 0.77);
    float chops = sin(11.13 * z - 7.12 * x + 1.26 * cos(c) + eddy * 1.83);
    float ripple = sin(41.47 * z - 18.39 * x + 1.62 * grain + detail - t * 1.24);
    float sparkle = 0.47 * middle * chops + fine * (0.54 * grain + 0.59 * ripple);
    float lateral = 0.037 * sin(b) - 0.044 * cos(a) + 0.023 * cap + middle * 0.038 * cos(d) + 0.065 * sparkle;
    float slope = 0.104 * sin(a) + 0.093 * cos(b) + 0.102 * cap + 0.061 * sparkle;
    // Feed the actual surface slopes into the Astra lighting as a soft detail.
    vec3 relief = normalize(cross(dFdx(vRiverWorld), dFdy(vRiverWorld)));
    float up = sign(relief.y);
    lateral = lateral + relief.x * up * 0.26;
    slope = slope + relief.z * up * 0.31;
    vec3 normal = normalize(vec3(lateral, full, slope));
    float facing = clamp(dot(eye, normal), zero, full);
    float grazing = full - facing;
    float horizon = grazing * grazing;
    float sheen = smoothstep(0.23, 0.78, 0.46 + slope + 0.72 * lateral + 0.09 * turn);
    vec3 deep = vec3(0.0028, 0.0076, 0.0173);
    vec3 steel = vec3(0.019, 0.044, 0.083);
    vec3 water = mix(deep, steel, sheen * (0.77 + 0.22 * horizon));
    water = water + vec3(0.009, 0.017, 0.029) * horizon;
    // Smooth capillary glints. No tile masks, threshold cut-outs or white foam.
    float glint = smoothstep(0.225, 0.41, slope + 0.062 * cap + 0.12 * sparkle) * (0.18 + 0.82 * roughZone);
    water = water + vec3(0.063, 0.087, 0.117) * glint;
    float skyShard = smoothstep(0.69, 0.98, 0.52 * cap + 0.67 * sparkle + 0.25 * sin(b));
    water = water + vec3(0.031, 0.044, 0.063) * skyShard * (0.21 + 0.79 * horizon);
    float lamps = cos(0.43 * along + 0.73 * sin(0.19 * along) + 0.89 * lateral + 0.38 * eddy + 0.084 * x);
    float amber = smoothstep(0.34, 0.98, bank) * smoothstep(0.44, 0.99, lamps);
    float facets = smoothstep(0.071, 0.32, 0.16 * cap + 0.91 * lateral + 0.53 * slope + 0.15 * sparkle);
    water = water + vec3(0.172, 0.081, 0.026) * amber * (0.048 + facets);
    riverColor = vec4(water, full);
}
