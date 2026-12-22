// Shared soft cel lighting of the modular characters: two tones with a soft edge and a
// thin rim, on top of the world's own ambient light, so they follow day, night and lamps.
uniform vec3 shade_tint : source_color = vec3(0.86, 0.72, 0.78);
uniform float ramp_mid : hint_range(-1.0, 1.0) = 0.08;
uniform float ramp_soft : hint_range(0.01, 1.0) = 0.16;
uniform float rim_strength : hint_range(0.0, 1.0) = 0.16;

void light() {
	float n = dot(NORMAL, LIGHT);
	float lit = smoothstep(ramp_mid - ramp_soft, ramp_mid + ramp_soft, n);
	vec3 tone = mix(shade_tint, vec3(1.0), lit);
	float rim = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0) * rim_strength * lit;
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * (tone + rim) / PI;
}
