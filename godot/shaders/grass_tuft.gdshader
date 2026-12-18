// Painted grass tufts for the AI MANSION lawn (VIS-B, repainted in VIS-GRASS).
// One MultiMesh per 12 x 12 m block draws thousands of tufts in a single draw call.
//
// Look: every tuft takes its colour from the painted lawn field at its root (the same
// field the ground under it uses), so tufts melt into the soil like brush strokes; the
// blade only adds a lighter, warmer tip. Light wraps softly and shadows turn cool.
// Motion (WorldWind 3): coherent breeze waves, gust fronts that travel across the
// lawn with a jagged foam-like edge (pl_wind_field; the old pl_gust_wave bands are
// gone), a slow swing with inertia, and tufts part around nearby characters.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

uniform float bend_amount = 0.26;
uniform float tip_lift : hint_range(0.0, 1.0) = 0.45;
// Wild lots: drier, more ochre tips.
uniform float wildness : hint_range(0.0, 1.0) = 0.0;
uniform float fleck_rate : hint_range(0.0, 0.2) = 0.045;
uniform float actor_bend = 0.55;

varying float v_h;
varying vec3 v_root;
varying float v_variation;
varying float v_cloud;
varying float v_gust;
varying float v_fleck;
varying vec3 v_ground;
varying float v_sunny;
varying float v_blade_ao;
varying float v_wild;

void vertex() {
	// COLOR.r: 0 root .. 1 tip; COLOR.g: blade id; COLOR.b: stiffness; COLOR.a: blade AO.
	float h = clamp(COLOR.r, 0.0, 1.0);
	float blade_id = COLOR.g;
	float stiff = mix(0.70, 1.30, clamp(COLOR.b, 0.0, 1.0));
	float blade_ao = mix(0.78, 1.0, clamp(COLOR.a, 0.0, 1.0));
	v_h = h;
	v_variation = INSTANCE_CUSTOM.r;
	v_blade_ao = blade_ao;
	v_wild = clamp(max(wildness, INSTANCE_CUSTOM.a), 0.0, 1.0);
	vec3 root_w = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	v_root = root_w;

	// Inertia of a grass blade: it answers a passing front ~0.1 s late.
	const float GRASS_LAG = 0.10;
	// Natural sway frequency (wind_phase advances ~1.35 per second at normal speed).
	const float GRASS_OMEGA = 1.75;
	// One frequency for every tuft: per-tuft frequencies drift apart over minutes of
	// play until neighbours swing at random (the old shimmer). Only phases differ.
	float bend = pow(h, 2.0);

	vec2 wind_disp = vec2(0.0);
	float gust_crest = 0.0;
	if (wind_strength > 0.001) {
		float bend_scale = bend_amount / 0.26;
		// WorldWind 3 field (replaces the swinging pl_gust_wave pattern): period 2 and 3
		// fronts sampled with the blade's lag; period 1 as drifting breeze patches.
		float gust_mask = 0.0;
		float strong_mask = 0.0;
		pl_wind_field(root_w.xz, GRASS_LAG, gust_mask, strong_mask);
		float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(root_w.xz);
		vec2 ldir = wf_lean_dir(gust_mask, strong_mask);
		vec2 lperp = vec2(-ldir.y, ldir.x);
		// Coherent phase: neighbouring tufts sway almost together (soft waves), with a
		// little per-tuft and per-blade offset so a tuft never looks like one stiff card.
		float ph = wf_phase(root_w.xz) + (INSTANCE_CUSTOM.r - 0.5) * 0.9 + blade_id * 0.35;
		float t = wind_phase * GRASS_OMEGA;
		// Steady lean grows with the air pushing it; the swing rides on top of it.
		float lean = 0.060 * breeze_w + 0.20 * gust_mask + 0.30 * strong_mask;
		float amp = 0.090 * breeze_w + 0.050 * gust_mask + 0.075 * strong_mask;
		float sway = sin(t + ph);
		float cross_sway = sin(t * 0.83 + ph * 1.3 + 1.7);
		wind_disp = (ldir * (lean + amp * sway) + lperp * (amp * 0.45 * cross_sway)) * bend_scale;
		gust_crest = clamp(gust_mask * 0.80 + strong_mask * 0.75, 0.0, 1.35);
	}
	v_gust = gust_crest;

	// Characters + damped wake part the grass radially with soft falloff.
	vec3 actor_push = pl_actors_push(root_w);
	vec3 wake_push = pl_wakes_push(root_w);
	vec2 push_xz = actor_push.xy * actor_bend + wake_push.xy * (actor_bend * 0.55);

	// Clamp max safe horizontal tip amplitude (0.42m normal, up to 0.52m in strong surges),
	// apply quadratic bend & stiffness, and preserve blade arc length via vertical drop_y.
	vec2 horiz_w = wind_disp + push_xz;
	float max_lean = mix(0.42, 0.52, clamp(wind_strong_strength, 0.0, 1.0));
	float horiz_len = length(horiz_w);
	if (horiz_len > max_lean) {
		horiz_w *= max_lean / horiz_len;
	}
	horiz_w *= bend / stiff;
	float drop_y = -min(max(0.0, VERTEX.y) * 0.58, dot(horiz_w, horiz_w) * 0.62);
	vec3 offset_world = vec3(horiz_w.x, drop_y, horiz_w.y);

	// Exact inverse linear transform so per-tuft tilt and non-uniform scale deform accurately.
	VERTEX += inverse(mat3(MODEL_MATRIX)) * offset_world;
	// Normals lean up a lot: the lawn is lit like one painted surface, with a little
	// per-blade facing left for texture.
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.86));
	v_cloud = pl_cloud(root_w.xz);
	// The painted field is evaluated once per vertex (constant per tuft): cheap and coherent.
	float sunny;
	v_ground = pl_lawn_color(root_w.xz, sunny);
	v_sunny = sunny;
	// A few blades carry a tiny yellow fleck at the tip (fallen petals, seed heads).
	v_fleck = step(1.0 - fleck_rate, fract(INSTANCE_CUSTOM.r * 37.0 + blade_id * 11.0));
}

void fragment() {
	vec3 ground = v_ground;
	float sunny = v_sunny;
	float h = v_h;
	// Root: darker and cooler, like the shade inside the tuft. Tip: lifted, warmer.
	vec3 root_col = mix(ground * 0.70, paint_cool * 0.62, 0.20);
	vec3 tip_col = mix(ground, mix(paint_light, paint_sun, 0.35 + sunny * 0.5), tip_lift);
	tip_col = mix(tip_col, paint_dry, v_wild * 0.45);
	vec3 col = mix(root_col, ground, smoothstep(0.0, 0.45, h));
	col = mix(col, tip_col, smoothstep(0.40, 1.0, h));
	col *= v_blade_ao;
	// Travelling gust wave crests catch a subtle warm sunlit sheen without shifting shadow/mid palette.
	col += vec3(0.055, 0.065, 0.015) * v_gust * smoothstep(0.35, 1.0, h);
	// Per-tuft value shift, subtle.
	col *= mix(0.94, 1.05, v_variation);
	col = mix(col, vec3(0.98, 0.86, 0.30), v_fleck * smoothstep(0.85, 1.0, h) * 0.85);
	ALBEDO = col;
	// Both faces keep the up-leaning normal (Godot flips it on back faces, which
	// turned the far side of each blade dark).
	NORMAL = FRONT_FACING ? NORMAL : -NORMAL;
	ROUGHNESS = 0.9;
	BACKLIGHT = col * 0.30 * h;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, v_h, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
