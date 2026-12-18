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
	// Flowers: a little heavier than grass (head on a stem), same coherent field.
	const float FLOWER_LAG = 0.16;
	const float FLOWER_OMEGA = 1.55;
	float bend = pow(h, 2.0);

	vec2 wind_disp = vec2(0.0);
	if (wind_strength > 0.001) {
		float gust_mask = 0.0;
		float strong_mask = 0.0;
		float field_w = pl_wind_field(root_w.xz, FLOWER_LAG, gust_mask, strong_mask);
		float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(root_w.xz);
		vec2 ldir = wf_lean_dir(gust_mask, strong_mask);
		vec2 lperp = vec2(-ldir.y, ldir.x);
		float ph = wf_phase(root_w.xz) + (INSTANCE_CUSTOM.r + INSTANCE_CUSTOM.b - 1.0) * 0.8;
		float t = wind_phase * FLOWER_OMEGA;
		float lean = 0.030 * breeze_w + 0.13 * gust_mask + 0.18 * strong_mask;
		float amp = 0.050 * breeze_w + 0.030 * gust_mask + 0.045 * strong_mask;
		// Heads nod a touch more where the air is busier.
		float nod = amp * (0.8 + 0.4 * field_w);
		wind_disp = (ldir * (lean + nod * sin(t + ph)) + lperp * (amp * 0.5 * sin(t * 0.79 + ph * 1.2 + 0.6))) * (bend_amount / 0.10);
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
