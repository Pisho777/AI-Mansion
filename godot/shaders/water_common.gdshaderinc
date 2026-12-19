// Shared water look for AI MANSION (ENV-WIND-WATER): pools now, lakes, fountains and
// reflecting pools later. Included by water_body.gdshader (refraction + depth) and
// water_body_lite.gdshader (low quality, no screen copies).
//
// The water has no animation of its own: it reads the same WorldWind state as the
// grass (wind_field.gdshaderinc).
//   - breeze: small, slow swell and faint ripples;
//   - a gust front crossing the water raises a ruffled, darker patch of ripples (a
//     "cat's paw") where the front is, travelling in the front's direction;
//   - the strong front builds bigger waves over the whole surface, and they settle
//     back as the event fades.
// The swell is a sum of a few waves with FIXED directions around the base wind
// direction; the wind only changes how strong each one is. A wave whose direction
// follows the drifting wind would swing its phase around the world origin and
// shimmer, which is exactly the bug WorldWind 3 removed from the grass.
//
// Caustics are a cheap procedural web (two animated cell layers), warped by the
// surface normal, brighter and sharper near the surface (steps, ledges) and dimmer
// and softer on the deep floor.

#include "res://shaders/wind_field.gdshaderinc"

global uniform float water_quality;
// Water clocks, summed up frame by frame in WorldWind.tick (WATER-CAUSTICS-01).
//   x, y  phases of the two caustic layers; z = swell seconds.
// All three are kept within one period of WB_K turns, and every frequency below is a
// multiple of 1/WB_K, so the wrap is invisible and the numbers never grow.
// NEVER multiply a running time by something the wind changes: a change of wind would then
// move the pattern by an amount that grows with the time played (the "whip").
global uniform vec4 water_phase;
// Distance the two ripple layers have drifted, inside WB_LATTICE noise cells.
global uniform vec4 water_drift;

const float WB_K = 64.0;
const float WB_LATTICE = 256.0;
// The waves bend the caustics at most this far (metres per metre of slope and depth).
const float WB_MAX_WARP = 0.30;

group_uniforms water_look;
uniform vec3 scatter_color : source_color = vec3(0.05, 0.36, 0.46);
uniform vec3 shallow_tint : source_color = vec3(0.55, 0.93, 0.95);
// Per-channel absorption per metre of water (red goes first: turquoise water).
uniform vec3 absorption = vec3(0.42, 0.085, 0.060);
uniform float clarity : hint_range(0.2, 2.0) = 1.0;
uniform float refraction_strength : hint_range(0.0, 0.08) = 0.022;
uniform float caustic_strength : hint_range(0.0, 3.0) = 1.15;
uniform float caustic_scale = 0.85;
uniform float specular_strength : hint_range(0.0, 4.0) = 1.0;
// Waves: calm amplitude and how much the wind adds (metres of height).
uniform float swell_calm = 0.010;
uniform float swell_wind = 0.030;
uniform float ripple_strength : hint_range(0.0, 2.0) = 1.0;
group_uniforms;

varying vec3 v_world;
// x = breeze, y = gust front x strength, z = strong front x strength, w = total push.
varying vec4 v_wind;
varying vec2 v_wdir;
varying float v_caustic;
varying vec3 v_caustic_tint;

float wb_hash(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

vec2 wb_hash2(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.xx + p3.yz) * p3.zy);
}

// Local wind over the water (same fronts as the lawn, no lag: water is light).
vec4 wb_wind_at(vec2 xz, out vec2 wdir) {
	float breeze = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(xz);
	float g = wf_gust_front(xz, 0.0) * clamp(wind_gust_strength, 0.0, 2.5);
	float s = wf_strong_front(xz, 0.0) * clamp(wind_strong_strength, 0.0, 2.5);
	wdir = wf_lean_dir(g, s);
	float total = breeze * 0.9 + g * 1.6 + s * 2.4;
	return vec4(breeze, g, s, total);
}

// Seconds of the swell: follows the wind speed preset.
float wb_time() {
	return water_phase.z;
}

// Same noise as the wind, on a lattice that repeats, so a drift can wrap around.
float wb_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float n00 = dot(wf_grad2(mod(i, WB_LATTICE)), f);
	float n10 = dot(wf_grad2(mod(i + vec2(1.0, 0.0), WB_LATTICE)), f - vec2(1.0, 0.0));
	float n01 = dot(wf_grad2(mod(i + vec2(0.0, 1.0), WB_LATTICE)), f - vec2(0.0, 1.0));
	float n11 = dot(wf_grad2(mod(i + vec2(1.0, 1.0), WB_LATTICE)), f - vec2(1.0, 1.0));
	return clamp(0.5 + 0.72 * mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y), 0.0, 1.0);
}

// One wave of the swell. dir is fixed, so only the amplitude follows the wind.
vec3 wb_wave(vec2 xz, vec2 dir, float wavelength, float amp, float t) {
	float k = 6.2831853 / wavelength;
	float w = round(sqrt(9.81 * k) * WB_K) / WB_K;
	float ph = k * dot(dir, xz) - w * t;
	// x = height, yz = slope (d/dx, d/dz)
	return vec3(amp * sin(ph), amp * k * cos(ph) * dir);
}

// Swell: 4 waves fanned around the base wind direction, weighted by how well each
// one lines up with the local wind. Returns height (x) and slope (yz).
vec3 wb_swell(vec2 xz, vec4 wind, vec2 wdir, float t) {
	vec2 base = wf_base_dir();
	float energy = swell_calm * (0.6 + 0.8 * wind.x) + swell_wind * (wind.y * 0.9 + wind.z * 1.5);
	vec3 acc = vec3(0.0);
	const int N = 4;
	float ang[4] = float[](-0.62, -0.22, 0.17, 0.55);
	float lam[4] = float[](3.1, 1.9, 1.35, 0.95);
	float rel[4] = float[](1.0, 0.75, 0.55, 0.40);
	for (int i = 0; i < N; i++) {
		float ca = cos(ang[i]);
		float sa = sin(ang[i]);
		vec2 d = vec2(base.x * ca - base.y * sa, base.x * sa + base.y * ca);
		float align = 0.35 + 0.65 * max(dot(d, wdir), 0.0);
		acc += wb_wave(xz, d, lam[i], energy * rel[i] * align * align, t + float(i) * 1.7);
	}
	return acc;
}

// Gradient of value-free ripple noise (finite differences of the wind noise), moving
// with the breeze drift. Small capillary waves: the visible part of a cat's paw.
vec2 wb_ripples(vec2 xz) {
	vec2 p = xz * 3.1 - water_drift.xy;
	float e = 0.12;
	float n0 = wb_noise(p);
	vec2 g1 = vec2(wb_noise(p + vec2(e, 0.0)) - n0, wb_noise(p + vec2(0.0, e)) - n0) / e;
	vec2 q = xz * 6.7 + water_drift.zw;
	float m0 = wb_noise(q);
	vec2 g2 = vec2(wb_noise(q + vec2(e, 0.0)) - m0, wb_noise(q + vec2(0.0, e)) - m0) / e;
	return g1 * 0.020 + g2 * 0.010;
}

// World-space normal of the surface at xz (swell + wind ripples).
vec3 wb_normal(vec2 xz, vec4 wind, vec2 wdir, float t) {
	vec3 sw = wb_swell(xz, wind, wdir, t);
	// Calm water barely ripples; a passing front ruffles it hard.
	float ruffle = (0.35 * wind.x + 1.6 * wind.y + 1.9 * wind.z) * ripple_strength;
	vec2 slope = sw.yz + wb_ripples(xz) * ruffle;
	return normalize(vec3(-slope.x, 1.0, -slope.y));
}

// Animated cell distance: 0 on the borders between cells (where light focuses).
// `phase` comes from water_phase, already summed over the changing wind.
float wb_cells(vec2 p, float phase) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			vec2 h = wb_hash2(i + g);
			vec2 o = 0.5 + 0.38 * sin(phase * round((0.55 + 0.35 * h.yx) * WB_K) / WB_K + 6.2831853 * h);
			float d = length(g + o - f);
			if (d < d1) {
				d2 = d1;
				d1 = d;
			} else if (d < d2) {
				d2 = d;
			}
		}
	}
	return d2 - d1;
}

// Caustic light on a submerged point. depth = metres below the surface.
// Near the surface the web is bright and crisp; deeper it widens, blurs and fades.
float wb_caustics(vec2 xz, float depth, vec3 surf_n) {
	float dn = clamp(depth / 2.0, 0.0, 1.0);
	// The surface bends the light: warp by the surface slope, more with depth.
	vec2 warp = surf_n.xz * (0.6 + depth * 1.8);
	warp *= WB_MAX_WARP / max(WB_MAX_WARP, length(warp));
	vec2 p = (xz + warp) * caustic_scale;
	float width = mix(0.05, 0.30, dn);
	float c1 = 1.0 - smoothstep(0.0, width, wb_cells(p, water_phase.x));
	float c = c1 * c1;
	if (water_quality > 0.5) {
		float c2 = 1.0 - smoothstep(0.0, width * 1.2, wb_cells(p * 1.37 + vec2(3.1, 7.7), water_phase.y));
		c = c * 0.65 + c2 * c2 * 0.45 + c * c2 * 0.6;
	}
	float intensity = 1.35 * exp(-depth * 1.05) + 0.10;
	// Deep floor keeps a soft, even glow instead of crisp lines.
	float soft = mix(c, 0.35, dn * 0.6);
	return soft * intensity;
}

// Lighting shared by both variants: sun/moon glints with Fresnel, and the caustics
// computed in fragment() added as focused sunlight on the floor seen through water.
vec3 wb_light(vec3 n_v, vec3 l_v, vec3 e_v, vec3 light_color, float attenuation,
		bool directional, float sun_height, float caustic, vec3 caustic_tint) {
	vec3 h = normalize(l_v + e_v);
	float nh = max(dot(n_v, h), 0.0);
	float nv = max(dot(n_v, e_v), 0.0);
	float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
	float glint = pow(nh, 420.0) * 7.0 + pow(nh, 60.0) * 0.18;
	vec3 spec = light_color * attenuation * glint * (0.35 + fres) * specular_strength;
	if (directional) {
		// sun_height: how high the light is above the horizon (world up . light).
		float sun_up = clamp(sun_height * 1.5 + 0.1, 0.0, 1.0);
		spec += caustic_tint * light_color * attenuation * caustic * caustic_strength * sun_up * 0.32;
	}
	return spec;
}
