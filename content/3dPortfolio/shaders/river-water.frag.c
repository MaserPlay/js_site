// Astra river shader, integrated with ChatGPT assistance.
// River study: steel-blue sky and broken amber shore lights. World units: metres.
[[__minimazer_skip]] [[__glsl_in]] vec3 vRiverWorld;
[[__minimazer_skip]] [[__glsl_in]] vec3 vRiverEye;
[[__minimazer_skip]] [[__glsl_uniform]] float riverTime;
[[__minimazer_skip]] [[__glsl_uniform]] vec2 riverAcrossX;
[[__minimazer_skip]] [[__glsl_out]] vec4 riverColor;

// Continuous, non-repeating fields; only the interpolation grid is regular.
float surfaceHash(vec2 p) {
    vec2 q = fract(p * vec2(0.1031, 0.1379));
    q = q + dot(q, q.yx + 19.19);
    return fract(q.x * q.y);
}

float surfaceField(vec2 p) {
    vec2 cell = floor(p);
    vec2 weight = fract(p);
    weight = weight * weight * (float(3) - float(2) * weight);
    float nearSide = mix(surfaceHash(cell), surfaceHash(cell + vec2(float(1), float(0))), weight.x);
    float farSide = mix(surfaceHash(cell + vec2(float(0), float(1))), surfaceHash(cell + vec2(float(1))), weight.x);
    return mix(nearSide, farSide, weight.y);
}

void main() {
    float full = float(1);
    float zero = float(0);
    float x = vRiverWorld.x - riverAcrossX.x;
    float along = vRiverWorld.z;
    float bank = abs(x) / riverAcrossX.y;
    float rangeEye = length(vRiverEye);
    vec3 eye = normalize(vRiverEye);

    // Match the fixed zones on the mesh. Keep grazing reflections at the bridge.
    float overhead = smoothstep(0.36, 0.84, eye.y);
    float bend = sin(vRiverWorld.x * 0.187 + along * 0.113 + 0.91 * sin(along * 0.224 - vRiverWorld.x * 0.094));
    float pool = sin(along * 0.307 - vRiverWorld.x * 0.248 + bend * 1.37);
    float shoal = sin(vRiverWorld.x * 0.453 + along * 0.173 - pool * 0.84 + bend);
    float energy = smoothstep(zero - 0.49, 0.64, 0.48 * pool + 0.33 * shoal + 0.29 * bend);
    float t = riverTime;
    float z = along - t * 0.81;
    float turn = sin(x * 0.47 + z * 0.24 + t * 0.047);
    float eddy = sin(z * 0.72 - x * 0.26 - turn * 1.21);
    float u = x + 0.54 * eddy + 0.25 * sin(x * 1.37 + z * 0.62);
    float v = z + 0.68 * turn + 0.23 * sin(x * 1.17 - z * 0.38 + eddy);
    // The short trains shear past the anchored low-frequency field.
    float stretch = sin(x * 0.093 + z * 0.117 + 0.72 * sin(x * 0.23 - z * 0.058));
    // Broad smooth patches drift slower than the capillary waves; change phase
    // as well as amplitude so a patch doesn't look like a clipped wallpaper.
    vec2 flowCell = vec2(x * 0.39, (along - t * 0.53) * 0.17);
    flowCell = mix(flowCell, vec2(x * 0.201 + bend * 0.43, along * 0.137 + shoal * 0.32), overhead);
    float drift = surfaceField(flowCell);
    float wind = surfaceField(vec2(flowCell.y * 0.57 + flowCell.x * 1.71, flowCell.y * 2.69 - flowCell.x * 0.55));
    float roughPatch = 0.14 + 0.86 * smoothstep(0.24, 0.72, drift * 0.76 + wind * 0.24);
    float a = v * 1.36 + u * 0.29 - t * 0.088 + stretch * 1.37 + (drift - 0.5) * 4.1;
    float b = v * 2.71 - u * 0.83 + eddy * 0.75 + t * 0.15 - stretch * 0.84 + (wind - 0.5) * 2.8;
    float c = z * 4.93 + x * 1.84 + 1.64 * sin(u * 1.36 - v * 0.91) - t * 0.29;
    float d = z * 8.29 - u * 2.53 + 1.15 * sin(x * 2.53 + z * 1.72) + t * 0.31;
    float twist = sin(x * 0.82 + along * 0.43 - t * 0.34 + pool);
    a = mix(a, along * 1.23 + x * 0.52 - t * 1.13 + 1.71 * twist + 3.8 * drift, overhead);
    b = mix(b, along * 1.53 - x * 1.48 + t * 0.87 + 2.13 * eddy - 2.8 * wind, overhead);
    c = mix(c, along * 4.23 + x * 1.31 - t * 2.85 + 1.85 * sin(a) + 1.47 * cos(b), overhead);
    d = mix(d, along * 3.81 - x * 4.76 + t * 2.12 + 1.68 * sin(b) + 2.51 * twist, overhead);
    float roughZone = 0.54 + 0.19 * turn + 0.16 * eddy + 0.14 * stretch;
    float middle = full - smoothstep(29.5, 102.5, rangeEye);
    float fine = full - smoothstep(6.5, 26.5, rangeEye);
    float detail = sin(x * 5.13 + z * 16.8 + 1.43 * sin(c)) + 0.58 * sin(u * 8.11 - z * 24.7 + 1.53 * cos(d));
    float cap = cos(c) * (0.32 + roughZone * 0.68) + middle * 0.72 * sin(d) + fine * 0.43 * detail;
    // Sub-metre cross ripples fracture the soft crests when viewed at a grazing angle.
    float grain = sin(17.31 * x + 7.24 * z + 1.53 * sin(d) + t * 0.77);
    float chops = sin(11.13 * z - 7.12 * x + 1.26 * cos(c) + eddy * 1.83);
    float ripple = sin(41.47 * z - 18.39 * x + 1.62 * grain + detail - t * 1.24);
    float sparkle = 0.47 * middle * chops + fine * (0.54 * grain + 0.59 * ripple);
    float alongSin = sin(a);
    float alongCos = cos(a);
    float crossSin = sin(b);
    float crossCos = cos(b);
    float lateral = 0.037 * crossSin - 0.044 * alongCos + 0.023 * cap + middle * 0.038 * cos(d) + 0.065 * sparkle;
    float slope = 0.045 * alongSin + 0.042 * crossCos + 0.076 * cap + 0.061 * sparkle;
    float activity = mix(full, 0.15 + 0.85 * energy, overhead);
    lateral = lateral * activity;
    slope = slope * activity;
    // Feed the actual surface slopes into the Astra lighting as a soft detail.
    vec3 relief = normalize(cross(dFdx(vRiverWorld), dFdy(vRiverWorld)));
    float up = sign(relief.y);
    lateral = lateral + relief.x * up * 0.57;
    slope = slope + relief.z * up * 0.84;
    vec3 normal = normalize(vec3(lateral, full, slope));
    float facing = clamp(dot(eye, normal), zero, full);
    float grazing = full - facing;
    float horizon = grazing * grazing;
    // From above, see larger quiet/ruffled patches rather than parallel bands.
    // Preserve the stronger slope response when looking along the river.
    float waveSheen = 0.46 + slope + 0.72 * lateral + 0.09 * turn;
    // Keep broad reflection folds visible from the orbit camera. Their faces
    // are lit on one side with blue light and shaded on the other, while
    // shorter ripples break their outlines instead of painting on white caps.
    float fold = 0.64 * alongSin + 0.36 * crossCos;
    float shortWave = 0.72 * cap + 0.28 * sparkle;
    float crestFace = smoothstep(0.04, 0.55, fold * 0.46 + shortWave * 0.54 + lateral * 1.24);
    float leeFace = smoothstep(0.09, 0.62, alongCos * 0.64 + crossSin * 0.36 + lateral);
    float crestWeight = (0.53 + 0.47 * roughPatch) * activity;
    float topSheen = 0.39 + 0.12 * drift + 0.46 * vRiverWorld.y + (0.53 + 0.47 * roughPatch) * (slope * 0.85 + lateral * 0.89);
    float sheen = smoothstep(0.23, 0.78, mix(waveSheen, topSheen, overhead));
    vec3 deep = vec3(0.0028, 0.0076, 0.0173);
    vec3 steel = vec3(0.019, 0.044, 0.083);
    vec3 water = mix(deep, steel, sheen * (0.77 + 0.22 * horizon));
    water = water + vec3(0.009, 0.017, 0.029) * horizon;
    water = water * (full - 0.21 * overhead * leeFace * crestWeight);
    water = water + vec3(0.009, 0.023, 0.043) * overhead * crestFace * crestWeight;
    // Smooth capillary glints. No tile masks, threshold cut-outs or white foam.
    float glint = smoothstep(0.215, 0.46, slope + 0.062 * cap + 0.12 * sparkle) * mix(0.18 + 0.82 * roughZone, roughPatch * 0.51, overhead);
    water = water + vec3(0.045, 0.071, 0.105) * glint * (0.27 + 0.73 * wind);
    float skyShard = smoothstep(0.69, 0.98, 0.52 * cap + 0.67 * sparkle + 0.25 * crossSin);
    water = water + vec3(0.031, 0.044, 0.063) * skyShard * (0.21 + 0.79 * horizon) * mix(full, roughPatch * activity * 0.56, overhead);
    float lamps = cos(0.43 * along + 0.73 * sin(0.19 * along) + 0.89 * lateral + 0.38 * eddy + 0.084 * x);
    float amber = smoothstep(0.34, 0.98, bank) * smoothstep(0.44, 0.99, lamps);
    float facets = smoothstep(0.071, 0.32, 0.16 * cap + 0.91 * lateral + 0.53 * slope + 0.15 * sparkle);
    water = water + vec3(0.172, 0.081, 0.026) * amber * mix(0.039 + facets * (0.28 + 0.72 * wind), 0.051 + facets * roughPatch * 0.46, overhead);
    riverColor = vec4(water, full);
}
