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
	float h = clamp(UV.y, 0.0, 1.0);
	v_height = h;
	vec3 root_w = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	vec2 dir = pl_wind_dir();
	vec2 perp = vec2(-dir.y, dir.x);
	float phase = (INSTANCE_CUSTOM.r + INSTANCE_CUSTOM.b) * 6.2831853 + pl_hash21(root_w.xz) * 6.2831853;
	float bend = pow(h, 2.0);

	vec2 wind_disp = vec2(0.0);
	if (wind_strength > 0.001) {
		float w_strength = clamp(wind_strength, 0.0, 2.5);
		float wave = pl_gust_wave(root_w.xz);
		float breeze = 0.025 * wind_breeze_strength + sin(wind_phase * 0.95 + phase) * 0.035 * wind_breeze_strength;
		float gust_weight = (0.38 + 0.62 * wind_gust_strength) * w_strength;
		float gust_lean = wave * 0.14 * gust_weight;
		float cross_sway = cos(wind_phase * 0.88 + phase * 1.15) * (0.025 + 0.045 * wave) * gust_weight;
		float nod = sin(wind_phase * 1.45 + phase * 1.3) * 0.015 * clamp(wind_strength, 0.0, 2.0);
		wind_disp = (dir * (breeze + gust_lean + nod) + perp * cross_sway) * (bend_amount / 0.10);
	}

	vec3 actor_push = pl_actors_push(root_w);
	vec3 wake_push = pl_wakes_push(root_w);
	vec2 horiz_w = wind_disp + actor_push.xy * 0.18 + wake_push.xy * 0.10;
	float horiz_len = length(horiz_w);
	if (horiz_len > 0.24) {
		horiz_w *= 0.24 / horiz_len;
	}
	horiz_w *= bend;
	float drop_y = -min(max(0.0, VERTEX.y) * 0.50, dot(horiz_w, horiz_w) * 0.65);
	vec3 offset_world = vec3(horiz_w.x, drop_y, horiz_w.y);

	VERTEX += inverse(mat3(MODEL_MATRIX)) * offset_world;
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.6));
	v_cloud = pl_cloud(root_w.xz);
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
