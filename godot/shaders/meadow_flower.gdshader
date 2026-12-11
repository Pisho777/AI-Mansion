// Small wild flowers scattered in the lawn (VIS-B, repainted in VIS-GRASS). Same wind
// field, cloud shadows, light model and character push as the grass, so flowers and
// blades move and shade together. Vertex COLOR = albedo, UV.y = height ratio.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

uniform float bend_amount = 0.10;

varying float v_cloud;
varying float v_height;

void vertex() {
	float h = UV.y;
	v_height = h;
	vec3 root = MODEL_MATRIX[3].xyz;
	vec2 dir = pl_wind_dir();
	float t = TIME * wind_speed;
	float along = dot(root.xz, dir);
	float wave = sin(along * 0.42 - t * 1.6 + pl_noise(root.xz * 0.08) * 3.0) * 0.5 + 0.5;
	float gust = smoothstep(0.15, 0.95, pl_noise(root.xz * 0.05 - dir * t * 0.5));
	float nod = sin(t * 1.7 + INSTANCE_CUSTOM.b * 6.2831) * 0.5 + 0.5;
	float bend = wind_strength * (0.2 + 0.8 * wave * (0.35 + 0.65 * gust) + nod * 0.25);
	vec3 offset_world = vec3(dir.x, 0.0, dir.y) * bend * bend_amount * h * h;
	vec3 push = pl_actors_push(root);
	offset_world.xz += push.xy * 0.18 * h;
	offset_world.y -= clamp(push.z, 0.0, 1.0) * 0.08 * h;
	float s2 = max(0.0001, dot(MODEL_MATRIX[0].xyz, MODEL_MATRIX[0].xyz));
	VERTEX += (vec4(offset_world, 0.0) * MODEL_MATRIX).xyz / s2;
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.6));
	v_cloud = pl_cloud(root.xz, t);
}

void fragment() {
	ALBEDO = COLOR.rgb;
	// Both faces keep the up-leaning normal (Godot flips it on back faces, which
	// turned the far side of each blade dark).
	NORMAL = FRONT_FACING ? NORMAL : -NORMAL;
	ROUGHNESS = 0.8;
	BACKLIGHT = COLOR.rgb * 0.25;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, v_height * 0.6, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
