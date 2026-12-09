shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec3 grass_color_a : source_color = vec3(0.24, 0.49, 0.22);
uniform vec3 grass_color_b : source_color = vec3(0.35, 0.60, 0.27);
uniform vec3 dirt_color_a  : source_color = vec3(0.46, 0.34, 0.23);
uniform vec3 dirt_color_b  : source_color = vec3(0.56, 0.42, 0.29);
uniform vec3 rock_color_a  : source_color = vec3(0.39, 0.41, 0.44);
uniform vec3 rock_color_b  : source_color = vec3(0.51, 0.53, 0.56);
uniform float preview_opacity : hint_range(0.0, 1.0) = 1.0;
uniform vec3 preview_tint : source_color = vec3(1.0, 1.0, 1.0);

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying vec3 v_weights;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float value_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 3; i++) {
		v += amp * value_noise(p);
		p *= 2.07;
		amp *= 0.5;
	}
	return v;
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_weights = COLOR.rgb;
}

void fragment() {
	vec2 uv_p = v_world_pos.xz;
	float brush = fbm(uv_p * 0.45);
	float fine = value_noise(uv_p * 2.1);

	vec3 grass = mix(grass_color_a, grass_color_b, clamp(brush * 0.8 + fine * 0.3, 0.0, 1.0));
	vec3 dirt = mix(dirt_color_a, dirt_color_b, clamp(brush * 0.7 + fine * 0.35, 0.0, 1.0));
	vec3 rock = mix(rock_color_a, rock_color_b, clamp(brush * 0.6 + fine * 0.4, 0.0, 1.0));

	// Subtle slope rock accent for organic relief
	float slope = 1.0 - clamp(v_world_normal.y, 0.0, 1.0);
	float slope_rock = smoothstep(0.10, 0.28, slope) * 0.45;

	float w_grass = v_weights.r;
	float w_dirt = v_weights.g;
	float w_rock = max(v_weights.b, slope_rock);
	float total = max(0.001, w_grass + w_dirt + w_rock);

	vec3 col = (grass * w_grass + dirt * w_dirt + rock * w_rock) / total;
	col *= preview_tint;

	ALBEDO = col;
	ROUGHNESS = mix(0.88, 0.96, w_rock / total);
	METALLIC = 0.0;
	ALPHA = preview_opacity;
}
