// Painted lawn: shared colour field and light model (VIS-GRASS).
//
// Included by the grass blades, the lawn ground and the wild flowers so the three
// read as one painting: the colour of a tuft comes from the same world-space field
// as the soil under it, the blades only add a lighter, warmer tip. References:
// painted foliage backgrounds (soft patches of yellow-green and deep green, brush
// streaks, cool blue-green shadows) and stylized open-world grass (dense tufts,
// coloured shadows, wind waves, grass that parts around the player).
//
// The colours are uniforms with source_color, so they are converted to linear once
// and every material that includes this file can retune them.

#include "res://shaders/wind_field.gdshaderinc"

// Up to four characters that part the grass: xyz = feet position, w = radius (0 = off).
global uniform vec4 grass_actor_0;
global uniform vec4 grass_actor_1;
global uniform vec4 grass_actor_2;
global uniform vec4 grass_actor_3;
// Damped character wake trails behind moving characters: xyz = wake position, w = radius/weight (0 = off).
global uniform vec4 grass_wake_0;
global uniform vec4 grass_wake_1;
global uniform vec4 grass_wake_2;
global uniform vec4 grass_wake_3;

group_uniforms painted_palette;
uniform vec3 paint_deep : source_color = vec3(0.20, 0.44, 0.17);
uniform vec3 paint_mid : source_color = vec3(0.45, 0.69, 0.22);
uniform vec3 paint_light : source_color = vec3(0.68, 0.84, 0.29);
uniform vec3 paint_sun : source_color = vec3(0.90, 0.92, 0.47);
uniform vec3 paint_dry : source_color = vec3(0.78, 0.70, 0.36);
uniform vec3 paint_cool : source_color = vec3(0.22, 0.50, 0.46);
uniform vec3 shadow_tint : source_color = vec3(0.38, 0.52, 0.78);
uniform float shadow_fill : hint_range(0.0, 1.0) = 0.32;
uniform float cloud_shadows : hint_range(0.0, 1.0) = 0.50;
uniform float wrap_light : hint_range(0.0, 1.0) = 0.55;
group_uniforms;

float pl_hash21(vec2 p) {
	vec2 q = fract(p * vec2(0.1031, 0.1030));
	q += dot(q, q.yx + 33.33);
	return fract((q.x + q.y) * q.x);
}

// Same C2 quintic gradient noise as the wind field (one implementation).
float pl_noise(vec2 p) {
	return wf_noise(p);
}

float pl_fbm(vec2 p) {
	float v = 0.0;
	float w0 = 0.54;
	v += w0 * pl_noise(p);
	p = mat2(vec2(1.6, 1.2), vec2(-1.2, 1.6)) * p + vec2(17.1, 31.7);
	v += 0.30 * pl_noise(p);
	p = mat2(vec2(1.6, 1.2), vec2(-1.2, 1.6)) * p + vec2(17.1, 31.7);
	v += 0.16 * pl_noise(p);
	return v;
}

const vec2 PL_BRUSH_DIR = vec2(0.94, 0.34);

vec2 pl_wind_dir() {
	return wf_dir();
}

// Brush streaks: noise stretched along a fixed painterly stroke direction so ground
// and grass colours never spin across the world when wind rotates.
float pl_streaks(vec2 xz) {
	vec2 q = vec2(dot(xz, PL_BRUSH_DIR), dot(xz, vec2(-PL_BRUSH_DIR.y, PL_BRUSH_DIR.x)));
	return pl_fbm(q * vec2(0.55, 2.6));
}

// The painted colour of the lawn at a ground point (before lighting).
// x = lushness, y = sunny/dry, z = cool. Kept smooth so neighbouring tufts agree.
vec3 pl_lawn_color(vec2 xz, out float sunny) {
	float macro = pl_fbm(xz * 0.045 + vec2(13.1, -7.7));
	float meso = pl_fbm(xz * 0.16 + vec2(-3.4, 5.2));
	float streak = pl_streaks(xz * 0.9);
	// Base: deep green to mid green to light yellow-green, broad soft patches.
	float v = clamp(macro * 0.95 + (meso - 0.5) * 0.55 + (streak - 0.5) * 0.45, 0.0, 1.0);
	vec3 col = mix(paint_deep, paint_mid, smoothstep(0.26, 0.55, v));
	col = mix(col, paint_light, smoothstep(0.58, 0.88, v));
	// Sun-washed yellow patches and a few dry ochre spots.
	sunny = smoothstep(0.58, 0.84, pl_fbm(xz * 0.07 + vec2(41.0, 17.0)) + (streak - 0.5) * 0.25);
	col = mix(col, mix(paint_light, paint_sun, 0.6), sunny * 0.55);
	float dry = smoothstep(0.70, 0.90, pl_fbm(xz * 0.11 + vec2(-21.0, 33.0)));
	col = mix(col, paint_dry, dry * 0.40);
	// Cool, lush blue-green pockets (the bluish tones of the reference terrain).
	float cool = smoothstep(0.42, 0.18, pl_fbm(xz * 0.06 + vec2(7.0, 70.0)));
	col = mix(col, paint_cool, cool * 0.55);
	return col;
}

// Slow drifting cloud shadows (0 = clear, 1 = under a cloud), shared by ground and blades.
float pl_cloud(vec2 xz) {
	float c = pl_fbm((xz - wind_cloud_scroll) * 0.022);
	return smoothstep(0.52, 0.70, c) * cloud_shadows;
}

float pl_cloud(vec2 xz, float _t) {
	return pl_cloud(xz);
}

// Wind (WorldWind 3): the fronts live in wind_field.gdshaderinc, shared with the
// trees and the water. These entry points keep the lawn shaders' vocabulary.

// Intensity of whichever front is passing at xz (period 2 or 3), 0..~1.2.
float pl_foam_front(vec2 xz, float lag) {
	return max(wf_gust_front(xz, lag), wf_strong_front(xz, lag));
}

// 3-period wind field at a lawn point, sampled `lag` seconds in the past (inertia).
//   gust_mask   = period 2 front x wind_gust_strength
//   strong_mask = period 3 front x wind_strong_strength
// Returns a 0..1.35 overall push used for secondary effects (sheen, nod amount).
float pl_wind_field(vec2 xz, float lag, out float gust_mask, out float strong_mask) {
	float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(xz);
	gust_mask = wf_gust_front(xz, lag) * clamp(wind_gust_strength, 0.0, 2.5);
	strong_mask = wf_strong_front(xz, lag) * clamp(wind_strong_strength, 0.0, 2.5);
	float raw = breeze_w * 0.55 + gust_mask * 0.85 + strong_mask * 1.10;
	return 1.35 * (1.0 - exp(-raw));
}

// Compatible entry point: travelling gust intensity with the breeze drift (wind_scroll).
float pl_gust_wave(vec2 xz) {
	float breeze_drift = 0.85 + 0.30 * pl_noise((xz - wind_scroll) * 0.055);
	return clamp(wf_gust_front(xz, 0.0) * breeze_drift, 0.0, 1.0);
}

// Painterly light: wrapped diffuse with a soft terminator, shadows that turn cool blue
// instead of black, and cloud shadows that dim the direct light.
// Point and spot lights (garden lamps at night) get plain wrapped light: the cool fill
// and the cloud shadows belong to the sun and moon only, and a fill outside a lamp's
// range would light the lawn in square patches.
void pl_light(vec3 normal, vec3 light, vec3 light_color, float attenuation, float cloud, float height,
		vec3 view, vec3 albedo, bool directional, inout vec3 diffuse) {
	float ndl = dot(normal, light);
	float wrapped = clamp((ndl + wrap_light) / (1.0 + wrap_light), 0.0, 1.0);
	wrapped = smoothstep(0.0, 1.0, wrapped);
	vec3 c = light_color / PI;
	if (!directional) {
		diffuse += c * wrapped * attenuation;
		return;
	}
	float lit = wrapped * attenuation * (1.0 - cloud * 0.6);
	// Direct light, a touch warmer where it is strongest.
	diffuse += c * lit * mix(vec3(1.0), vec3(1.06, 1.02, 0.90), lit * height);
	// Coloured shadow: what the direct light would have given comes back as cool bounce.
	diffuse += c * (1.0 - lit) * shadow_tint * shadow_fill;
	// Sun shining through the blade tips when looking towards the light.
	float through = pow(clamp(dot(view, -light), 0.0, 1.0), 3.0) * height * height * attenuation;
	diffuse += c * through * vec3(0.55, 0.62, 0.18) / max(albedo, vec3(0.12)) * 0.20;
}

// Bend away from nearby characters. Returns a world-space XZ push and a flatten amount.
vec3 pl_actor_push(vec4 actor, vec3 root) {
	if (actor.w <= 0.0) {
		return vec3(0.0);
	}
	vec2 d = root.xz - actor.xz;
	float dist = length(d);
	float dy = abs(root.y - actor.y);
	float k = (1.0 - smoothstep(actor.w * 0.25, actor.w, dist)) * (1.0 - smoothstep(0.8, 1.6, dy));
	vec2 dir = dist > 0.001 ? d / dist : vec2(1.0, 0.0);
	return vec3(dir * k, k);
}

vec3 pl_actors_push(vec3 root) {
	return pl_actor_push(grass_actor_0, root) + pl_actor_push(grass_actor_1, root)
		+ pl_actor_push(grass_actor_2, root) + pl_actor_push(grass_actor_3, root);
}

vec3 pl_wakes_push(vec3 root) {
	return pl_actor_push(grass_wake_0, root) + pl_actor_push(grass_wake_1, root)
		+ pl_actor_push(grass_wake_2, root) + pl_actor_push(grass_wake_3, root);
}
