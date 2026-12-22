// River rocks (VIS-RIVER-01): cut stone with moss on top, dark and wet at the waterline.
// INSTANCE_CUSTOM.r = height of the water beside the rock (world y), .g = tone.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/painted_lawn.gdshaderinc"

varying vec3 v_world;
varying vec3 v_n;
varying flat vec2 v_info;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_n = normalize(mat3(MODEL_MATRIX) * NORMAL);
	v_info = INSTANCE_CUSTOM.rg;
}

void fragment() {
	vec2 q = vec2(dot(v_world.xz, vec2(1.0, 0.75)), v_world.y * 1.2 + dot(v_world.xz, vec2(-0.45, 0.60)));
	float n = pl_fbm(q * 2.6);
	vec3 col = mix(vec3(0.24, 0.24, 0.26), vec3(0.54, 0.49, 0.41), clamp(n * 0.8 + v_info.y * 0.45, 0.0, 1.0));
	col *= 0.74 + 0.36 * pl_noise(q * 7.0) + 0.16 * pl_noise(q * 23.0);
	col = mix(col, col * 0.62, smoothstep(0.62, 0.70, pl_noise(q * vec2(1.2, 5.0) + 30.0)) * 0.7);
	float above = v_world.y - v_info.x;
	float moss = smoothstep(0.50, 0.85, v_n.y + (n - 0.5) * 0.9) * smoothstep(0.12, 0.34, above);
	col = mix(col, mix(vec3(0.23, 0.36, 0.11), vec3(0.45, 0.58, 0.20), pl_noise(q * 6.0)), moss * 0.85);
	float line = 0.06 + 0.035 * sin(TIME * 1.9 - v_world.x - v_world.z) + (n - 0.5) * 0.08;
	float wet = smoothstep(line + 0.07, line, above);
	ALBEDO = col * mix(1.0, 0.50, wet);
	ROUGHNESS = mix(0.88, 0.25, wet);
	SPECULAR = mix(0.15, 0.55, wet);
}
