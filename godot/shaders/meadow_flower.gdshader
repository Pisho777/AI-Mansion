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
		float gust_mask = 0.0;
		float strong_mask = 0.0;
		float field_w = pl_wind_field(root_w.xz, gust_mask, strong_mask);
		float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5);
		float breeze = (0.025 + 0.035 * sin(wind_phase * 0.95 + phase)) * breeze_w;
		float surge_lean = (gust_mask * 0.14 + strong_mask * 0.18) * (0.55 + 0.45 * w_strength);
		float curl_n = pl_noise((root_w.xz - wind_gust_scroll) * 0.12 + vec2(4.2, -7.1)) - 0.5;
		float cross_sway = (cos(wind_phase * 0.88 + phase * 1.15) * 0.60 + curl_n * 0.80)
			* (0.022 * breeze_w + 0.055 * (gust_mask + strong_mask));
		float nod = sin(wind_phase * 1.45 + phase * 1.3) * 0.015 * (0.4 + 0.6 * field_w);
		wind_disp = (dir * (breeze + surge_lean + nod) + perp * cross_sway) * (bend_amount / 0.10);
	}

	vec3 actor_push = pl_actors_push(root_w);
	vec3 wake_push = pl_wakes_push(root_w);
	vec2 horiz_w = wind_disp + actor_push.xy * 0.18 + wake_push.xy * 0.10;
	float max_lean = mix(0.24, 0.30, clamp(wind_strong_strength, 0.0, 1.0));
	float horiz_len = length(horiz_w);
	if (horiz_len > max_lean) {
		horiz_w *= max_lean / horiz_len;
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
