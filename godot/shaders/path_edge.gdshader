// Worn soil band around paths and terraces (VIS-B). The mesh is a frame outside the
// path rectangle; the band fades into the lawn with an irregular, painted edge.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_back, diffuse_burley;

instance uniform vec4 rect = vec4(0.0, 0.0, 1.0, 1.0); // centre xz, half size xz
instance uniform float margin = 0.55;
uniform vec3 soil_a : source_color = vec3(0.58, 0.48, 0.34);
uniform vec3 soil_b : source_color = vec3(0.70, 0.62, 0.46);

varying vec3 v_world;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float value_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 q = abs(v_world.xz - rect.xy) - rect.zw;
	float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
	float n = value_noise(v_world.xz * 2.3) * 0.6 + value_noise(v_world.xz * 7.0) * 0.4;
	float reach = margin * mix(0.35, 1.0, n);
	float a = 1.0 - smoothstep(reach * 0.35, reach, d);
	vec3 col = mix(soil_a, soil_b, value_noise(v_world.xz * 3.1));
	ALBEDO = col;
	ROUGHNESS = 0.95;
	ALPHA = a * 0.75;
}
