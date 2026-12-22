// Noise and foam shared by the stirred water (water_churn) and the river (river_water).

float hash21(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
	return vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.3) * 0.29 + vnoise(p * 4.3 - 3.1) * 0.16;
}

// Foam structure: soft clots with round holes, like real bubbles seen from above.
float foam_pattern(vec2 p) {
	vec2 q = p * 13.0;
	vec2 i = floor(q);
	vec2 f = fract(q);
	float d = 1.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			float h = hash21(i + g);
			vec2 o = g + 0.5 + (vec2(h, fract(h * 57.3)) - 0.5) * 0.8;
			d = min(d, length(f - o));
		}
	}
	return fbm(p * 4.2) * 0.80 + d * 0.30;
}
