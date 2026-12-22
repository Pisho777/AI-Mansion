// Worn soil band around paths and terraces (VIS-B). The mesh is a frame outside the
// path rectangle. VIS-EXT-01: earth by the stones, then moss, then the lawn's own colour,
// so there is no visible line between the path, the soil and the grass.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_back, diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

instance uniform vec4 rect = vec4(0.0, 0.0, 1.0, 1.0); // centre xz, half size xz
instance uniform float margin = 0.55;
uniform vec3 soil_a : source_color = vec3(0.40, 0.31, 0.20);
uniform vec3 soil_b : source_color = vec3(0.55, 0.45, 0.30);
uniform vec3 moss : source_color = vec3(0.36, 0.47, 0.19);

varying vec3 v_world;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 xz = v_world.xz;
	vec2 q = abs(xz - rect.xy) - rect.zw;
	float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
	float n = pl_noise(xz * 1.6) * 0.5 + pl_noise(xz * 4.7 + 9.0) * 0.3 + pl_noise(xz * 13.0) * 0.2;
	// Bare earth only here and there: in most places moss and grass reach the stones.
	float worn = smoothstep(0.50, 0.70, pl_noise(xz * 0.55 + vec2(3.0, 61.0)));
	float k = clamp(d / (margin * mix(0.30, 1.25, n)) + (1.0 - worn) * 0.42, 0.0, 1.0); // 0 bare, 1 lawn
	float sunny;
	vec3 lawn = pl_lawn_color(xz, sunny) * 0.82;
	vec3 col = mix(soil_a, soil_b, pl_noise(xz * 6.0));
	col = mix(col, moss, smoothstep(0.15, 0.55, k + (n - 0.5) * 0.4));
	col = mix(col, lawn, smoothstep(0.40, 0.95, k));
	ALBEDO = col;
	ROUGHNESS = 0.95;
	ALPHA = (1.0 - smoothstep(0.45, 1.0, k)) * 0.92;
}

void light() {
	float cloud = LIGHT_IS_DIRECTIONAL ? pl_cloud(v_world.xz) : 0.0;
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, cloud, 0.0, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
