// WorldWind shared field (WorldWind 3, ENV-WIND-WATER).
//
// One air mass for every shader that moves with the wind: grass, flowers, bushes,
// tree canopies and water. WorldWind (scripts/world/world_wind.gd) runs the three
// periods on the CPU and pushes their state here as global uniforms:
//   Period 1  breeze  wind_breeze_strength, drifting patches (wind_scroll).
//   Period 2  gust    a local front that travels across the garden: origin, head
//                     position and lateral half width in wind_gust_front, its own
//                     fixed direction in wind_front_dirs.xy.
//   Period 3  strong  a front that crosses the whole map: wind_strong_front,
//                     wind_front_dirs.zw; behind its head the wind stays up until
//                     the CPU envelope (wind_strong_strength) fades it out.
//
// Why the fronts carry their own direction and origin: sampling a pattern with
// dot(p - scroll, current_dir) makes it swing around the world origin with an arm
// as long as the distance the wind already travelled, so after minutes of play the
// gust pattern whipped several noise cells per second (the "trembling grass").
// Here a front keeps the direction it was born with and the arm is never longer
// than the distance from its origin.
//
// Inertia: callers pass a lag (seconds). A heavy tree samples the front where it
// was `lag` seconds ago, so it leans after the grass under it, and the difference
// between two lags gives a cheap overshoot/recoil without any per-plant state.

#ifndef WIND_FIELD_INC
#define WIND_FIELD_INC

global uniform vec2 wind_direction;
global uniform vec2 wind_base_direction;
global uniform float wind_strength;
global uniform float wind_speed;
global uniform vec2 wind_scroll;
global uniform vec2 wind_cloud_scroll;
global uniform float wind_phase;
global uniform float wind_breeze_strength;
global uniform float wind_gust_strength;
global uniform float wind_strong_strength;
global uniform vec2 wind_gust_scroll;
global uniform vec2 wind_strong_scroll;
global uniform vec2 wind_gust_offset;
// xy = origin (world XZ), z = head distance travelled (m), w = lateral half width (m).
global uniform vec4 wind_gust_front;
// xy = origin (world XZ), z = head distance travelled (m), w = leading-edge length (m).
global uniform vec4 wind_strong_front;
// xy = gust front direction, zw = strong front direction (unit vectors).
global uniform vec4 wind_front_dirs;
// x = gust seed, y = strong seed, z = gust head speed (m/s), w = strong head speed (m/s).
global uniform vec4 wind_event_params;

vec2 wf_grad2(vec2 i) {
	// Trig-free 2D gradient vector (no axis bias, no (0,0) singularity).
	vec2 p = fract(i * vec2(0.1031, 0.1030));
	p += dot(p, p.yx + 33.33);
	vec2 g = fract(vec2((p.x + p.y) * p.x, (p.x + p.y) * p.y)) * 2.0 - 1.0;
	return normalize(g + vec2(0.0001));
}

// C2 quintic 2D gradient noise in [0, 1].
float wf_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float n00 = dot(wf_grad2(i), f);
	float n10 = dot(wf_grad2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
	float n01 = dot(wf_grad2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
	float n11 = dot(wf_grad2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
	float val = mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y);
	return clamp(0.5 + 0.72 * val, 0.0, 1.0);
}

// Ridged noise: creases become sharp points (the "pontas" of a foam line).
float wf_ridge(vec2 p) {
	return 1.0 - abs(2.0 * wf_noise(p) - 1.0);
}

vec2 wf_dir() {
	return normalize(wind_direction + vec2(0.0001));
}

vec2 wf_base_dir() {
	return normalize(wind_base_direction + vec2(0.0001));
}

// One travelling wind front, shaped like the foam line of a wave on the beach:
// a sharp, jagged leading edge (capes, points, bays), a body broken into foamy
// patches and calm pockets, and a tail that fades behind it.
//   origin/dir   where the front was born and where it goes (fixed per event)
//   head         metres the leading edge has travelled from the origin
//   half_width   lateral extent (<= 0: unbounded, the whole map)
//   lead, tail   rise length of the edge and decay length behind it (m)
//   breakup      how much the foam patches modulate the body (0..1)
float wf_event_front(vec2 xz, vec2 dir, vec2 origin, float head, float half_width,
		float lead, float tail, float breakup, float seed) {
	vec2 perp = vec2(-dir.y, dir.x);
	vec2 rel = xz - origin;
	// Frame that travels with the air: the shapes ride along with the front.
	vec2 adv = rel - dir * head;
	// Coarse warp bends the line into sweeping capes and bays.
	vec2 w1 = (vec2(wf_noise(adv * 0.045 + vec2(seed, 11.4)),
			wf_noise(adv * 0.045 + vec2(-18.7, seed))) - 0.5) * 9.0;
	vec2 q = rel + w1;
	float a = dot(q, dir);
	float c = dot(q, perp);
	// Jagged edge: ridged noise along the line gives points and angles, a finer
	// octave gives the frayed fingers. The pattern drifts slowly as the head moves.
	float jag = (wf_ridge(vec2(c * 0.075 + seed, head * 0.015)) * 0.68
			+ wf_ridge(vec2(c * 0.23 - seed, 3.7 + head * 0.03)) * 0.32) * 7.5;
	float d = head + jag - a;
	float prof = smoothstep(0.0, lead, d) * exp(-max(d, 0.0) / tail);
	if (half_width > 0.0) {
		float cc = (c + (wf_noise(vec2(a * 0.05, seed)) - 0.5) * half_width * 0.6) / half_width;
		prof *= exp(-cc * cc * 1.4);
	}
	float foam = wf_noise(adv * 0.10 + vec2(seed * 0.37, 5.1)) * 0.62
			+ wf_noise(adv * 0.26 + vec2(2.3, seed)) * 0.38;
	return prof * mix(1.0, 0.30 + 1.05 * smoothstep(0.22, 0.78, foam), breakup);
}

// Period 2 front intensity (0..~1.2) at xz, as it was `lag` seconds ago.
float wf_gust_front(vec2 xz, float lag) {
	if (wind_gust_strength <= 0.001) {
		return 0.0;
	}
	float head = wind_gust_front.z - wind_event_params.z * lag;
	return wf_event_front(xz, wind_front_dirs.xy, wind_gust_front.xy, head, wind_gust_front.w,
			2.4, 12.0, 0.85, wind_event_params.x);
}

// Period 3 front intensity (0..~1.1) at xz, as it was `lag` seconds ago.
float wf_strong_front(vec2 xz, float lag) {
	if (wind_strong_strength <= 0.001) {
		return 0.0;
	}
	float head = wind_strong_front.z - wind_event_params.w * lag;
	return wf_event_front(xz, wind_front_dirs.zw, wind_strong_front.xy, head, 0.0,
			wind_strong_front.w, 1.0e5, 0.45, wind_event_params.y);
}

// Period 1: slow drifting breeze patches (0.55..1), never rotated with the wind.
float wf_breeze_patch(vec2 xz) {
	return 0.55 + 0.45 * wf_noise((xz - wind_scroll) * 0.055);
}

// Direction a plant leans: the drifting breeze direction, pulled towards the
// direction of whichever front is pushing it.
vec2 wf_lean_dir(float gust, float strong) {
	vec2 d = wf_dir() * 0.6 + wind_front_dirs.xy * gust * 2.0 + wind_front_dirs.zw * strong * 2.0;
	return normalize(d + vec2(0.0001));
}

// Spatially coherent sway phase: neighbouring plants are nearly in step, so the
// breeze reads as soft waves crossing the lawn instead of salt-and-pepper shimmer.
// Uses the fixed base direction (not the drifting one) so the phase never swings.
float wf_phase(vec2 xz) {
	return wf_noise(xz * 0.06 + vec2(3.3, 1.7)) * 9.0 - dot(xz, wf_base_dir()) * 0.45;
}

#endif
