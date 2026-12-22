// Water moved by jets (VIS-EXT-01): hot tub, bath and fountain basins. The pool is calm
// water with caustics (water_body.gdshader); this one is stirred water: foam that is born
// at each jet, is carried away by the current and gathers at the rim, a surface that
// boils where the air comes up, and small bubbles that pop. No caustics.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

#include "res://shaders/water_foam.gdshaderinc"

const int MAX_SPOTS = 12;
// Each spot: x, z in model space, then its direction. Direction 0 = water falling from
// above or air rising (spreads in circles); otherwise a wall jet that pushes that way.
uniform vec4 spots[MAX_SPOTS];
uniform int spot_count = 0;
uniform vec2 half_size = vec2(1.0, 1.0);
uniform bool oval = false;
uniform float inner_radius = 0.0; // a fountain foot in the middle: foam laps around it
uniform float power : hint_range(0.0, 2.0) = 1.0;
uniform float reach = 0.9; // metres a jet stays strong
uniform float spread = 0.16; // half width of a jet at its mouth
uniform float foam_amount : hint_range(0.0, 2.0) = 1.0;
uniform float glow : hint_range(0.0, 2.0) = 0.0; // underwater lamps, seen through the foam
uniform vec3 deep_color : source_color = vec3(0.05, 0.34, 0.45);
uniform vec3 air_color : source_color = vec3(0.36, 0.77, 0.80); // water full of fine air
uniform vec3 foam_color : source_color = vec3(0.95, 0.99, 1.0);
uniform float alpha : hint_range(0.0, 1.0) = 0.93;

varying vec2 v_p;

// Metres to the rim (and to the fountain foot).
float rim_distance(vec2 p) {
	float d;
	if (oval) {
		float k = length(p / half_size);
		d = (1.0 - k) * min(half_size.x, half_size.y);
	} else {
		vec2 q = half_size - abs(p);
		d = min(q.x, q.y);
	}
	return inner_radius > 0.0 ? min(d, length(p) - inner_radius) : d;
}

// xy = current (m/s), z = how much air and foam the jets make here, w = boiling.
vec4 stir(vec2 p) {
	vec2 vel = vec2(0.0);
	float air = 0.0;
	float boil = 0.0;
	for (int i = 0; i < spot_count; i++) {
		vec2 rel = p - spots[i].xy;
		vec2 dir = spots[i].zw;
		if (dot(dir, dir) < 0.01) {
			float d = length(rel);
			float k = exp(-d / (reach * 0.42));
			vel += rel / max(d, 0.04) * k * 0.55;
			air += exp(-d * d / (spread * spread * 2.2)) + k * 0.36;
			boil += exp(-d * d / (spread * spread * 3.0));
		} else {
			float along = dot(rel, dir);
			float w = spread + max(along, 0.0) * 0.32;
			// The plume wanders a little from side to side.
			float across = dot(rel, vec2(-dir.y, dir.x)) + sin(TIME * 1.3 + float(i) * 2.1) * 0.10 * max(along, 0.0);
			float k = exp(-across * across / (w * w)) * exp(-max(along, 0.0) / reach) * smoothstep(-0.10, 0.05, along);
			vel += dir * k * 0.95;
			air += k * 0.95;
			boil += k * smoothstep(0.0, 0.35, along);
		}
	}
	return vec4(vel, air, boil) * power;
}

// Expanding rings around the points where water falls.
float rings(vec2 p) {
	float h = 0.0;
	for (int i = 0; i < spot_count; i++) {
		if (dot(spots[i].zw, spots[i].zw) < 0.01) {
			float d = length(p - spots[i].xy);
			h += sin(d * 38.0 - TIME * 9.0 + float(i) * 1.9) * exp(-d / (reach * 0.40)) * smoothstep(0.02, 0.10, d);
		}
	}
	return h;
}

float surface_height(vec2 p, vec4 s) {
	float t = TIME;
	float chop = fbm(p * 3.4 - s.xy * 0.9 + vec2(t * 0.55, -t * 0.43)) - 0.5;
	float lumps = fbm(p * 7.5 + vec2(-t * 1.5, t * 1.8)) - 0.35;
	float lap = sin(rim_distance(p) * 21.0 + t * 3.1 + vnoise(p * 2.0) * 5.0) * exp(-max(rim_distance(p), 0.0) * 6.0);
	return chop * 0.022 * (0.5 + power * 0.5) + lumps * 0.060 * min(s.w, 1.2) + rings(p) * 0.007 * power + lap * 0.004;
}

void vertex() {
	v_p = VERTEX.xz;
	vec4 s = stir(v_p);
	VERTEX.y += surface_height(v_p, s) * smoothstep(0.0, 0.10, rim_distance(v_p));
}

void fragment() {
	vec2 p = v_p;
	vec4 s = stir(p);
	float t = TIME;
	float edge = rim_distance(p);

	// Foam rides the current. Two copies of the pattern take turns, so it is carried
	// along without ever stretching out of shape.
	vec2 vel = s.xy + (vec2(vnoise(p * 1.4 + t * 0.20), vnoise(p * 1.4 - t * 0.17 + 40.0)) - 0.5) * 0.30;
	float c0 = fract(t * 0.55);
	float c1 = fract(t * 0.55 + 0.5);
	float f0 = foam_pattern(p - vel * (c0 - 0.5) * 1.8);
	float f1 = foam_pattern(p - vel * (c1 - 0.5) * 1.8 + 11.7);
	float w = abs(c0 * 2.0 - 1.0);
	float pattern = mix(f0, f1, w);

	// How much foam there is: a lot at the jets, trails down the current, a line at the rim.
	float drift = smoothstep(0.42, 0.78, fbm(p * 1.7 - vel * 0.4 + vec2(t * 0.07, -t * 0.05)));
	float lap = exp(-max(edge, 0.0) / (0.055 + 0.030 * sin(t * 1.7 + (p.x + p.y) * 5.0)));
	float jet = min(s.z, 1.15);
	// Streaks along the current inside each plume.
	vec2 cdir = s.xy / max(length(s.xy), 0.05);
	float streak = vnoise(vec2(dot(p, vec2(-cdir.y, cdir.x)) * 17.0, dot(p, cdir) * 2.6 - t * 2.4)) - 0.5;
	float cover = clamp((jet * jet * 0.80 + drift * 0.20 * min(power, 1.0) + lap * 0.34) * foam_amount + streak * jet * 0.42, 0.0, 1.15);
	// Thin lace first, thick white foam only where there is plenty of it.
	float level = pattern - (0.74 - cover * 0.60);
	float lace = smoothstep(-0.02, 0.26, level);
	float foam = lace * 0.55 + smoothstep(0.14, 0.42, level) * 0.45;
	float ring = rings(p);
	foam = clamp(foam + smoothstep(0.30, 1.0, ring) * 0.38 * power, 0.0, 1.0);

	// Loose bubbles that grow and pop.
	vec2 bq = (p - vel * (c0 - 0.5) * 0.6) * 24.0;
	vec2 bi = floor(bq);
	float bh = hash21(bi);
	float life = fract(t * (0.5 + bh * 0.7) + bh * 9.0);
	float br = length(fract(bq) - 0.5 - (vec2(fract(bh * 31.0), fract(bh * 77.0)) - 0.5) * 0.4);
	float size = 0.26 * sqrt(life);
	float bubble = step(0.72 - min(s.z, 1.0) * 0.30, bh) * (smoothstep(0.09, 0.0, abs(br - size)) * 0.8 + smoothstep(size, size * 0.3, br) * 0.15) * step(life, 0.92);

	// Colour: deep water, turned milky turquoise by the air inside it.
	float body = clamp(jet * 0.62 + fbm(p * 2.3 + vec2(t * 0.16, -t * 0.12)) * 0.42, 0.0, 1.0);
	vec3 col = mix(deep_color, air_color, body);
	col = mix(col, foam_color, bubble * 0.55 * (1.0 - foam));
	col = mix(col, foam_color * mix(0.86, 1.0, pattern), foam * 0.94);

	// Relief from the height field.
	float e = 0.018;
	float h0 = surface_height(p, s);
	float hx = surface_height(p + vec2(e, 0.0), s);
	float hz = surface_height(p + vec2(0.0, e), s);
	vec3 n_m = normalize(vec3(-(hx - h0) / e * 1.5 - (foam_pattern(p + vec2(e, 0.0)) - foam_pattern(p)) * foam * 1.2, 1.0, -(hz - h0) / e * 1.5));
	NORMAL = normalize((VIEW_MATRIX * MODEL_MATRIX * vec4(n_m, 0.0)).xyz);

	ALBEDO = col;
	EMISSION = air_color * glow * (0.25 + body * 0.55) * (1.0 - foam * 0.55);
	ROUGHNESS = mix(0.10, 0.75, foam);
	SPECULAR = mix(0.55, 0.15, foam);
	ALPHA = mix(alpha, 1.0, max(foam, lap * 0.4));
}
