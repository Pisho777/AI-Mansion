// Shared motion of trees, bushes, hedges and garden flowers (WorldWind 3).
// The including shader must include wind_field.gdshaderinc first (painted_lawn does).

float pm_hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

// World-space offset of a vertex. h = 0 at the ground, 1 at the top of the plant.
//   origin   root of the plant (world)      wv      the vertex (world)
//   sway     lean of the top in a full gust, metres per metre of height
//   flutter  leaf flutter amplitude in metres, 0 for bark
//   inertia  seconds: heavier plants answer a passing front later
vec3 pm_offset(vec3 origin, vec3 wv, float h, float height, float sway, float flutter, float inertia, float natural_freq) {
	if (wind_strength <= 0.001) {
		return vec3(0.0);
	}
	float g_scale = clamp(wind_gust_strength, 0.0, 2.5);
	float s_scale = clamp(wind_strong_strength, 0.0, 2.5);
	float g_now = wf_gust_front(origin.xz, inertia) * g_scale;
	float s_now = wf_strong_front(origin.xz, inertia) * s_scale;
	float push = g_now * 0.85 + s_now * 1.15;
	// A later sample gives the recoil: the crown overshoots, then swings back and settles.
	float g_late = wf_gust_front(origin.xz, inertia + 0.9) * g_scale;
	float s_late = wf_strong_front(origin.xz, inertia + 0.9) * s_scale;
	float recoil = push - (g_late * 0.85 + s_late * 1.15);
	vec2 dir = wf_lean_dir(g_now, s_now);
	vec2 perp = vec2(-dir.y, dir.x);
	float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(origin.xz);
	float phase = wf_phase(origin.xz) + (pm_hash21(origin.xz) - 0.5) * 1.2;
	float t = wind_phase * natural_freq;
	float lean = 0.35 * breeze_w + push * (0.55 + 0.45 * clamp(wind_strength, 0.0, 2.5)) + recoil * 0.55;
	float amp = 0.30 * breeze_w + 0.30 * g_now + 0.45 * s_now;
	vec2 bend = dir * (lean + amp * sin(t + phase)) + perp * (amp * 0.45 * sin(t * 0.81 + phase * 1.3 + 1.1));
	vec3 off = vec3(bend.x, 0.0, bend.y) * sway * h * height * h * h;
	// Leaves within half a metre move together, so the crown rustles instead of vibrating.
	float f1 = sin(wind_phase * 2.4 + dot(wv, vec3(0.55, 0.35, 0.45)) + phase);
	float f2 = sin(wind_phase * 1.9 + dot(wv, vec3(-0.40, 0.60, 0.50)) + phase * 0.7);
	return off + vec3(f1, f2 * 0.5, f2) * flutter * h * (0.30 * breeze_w + 0.75 * g_now + 0.95 * s_now);
}
