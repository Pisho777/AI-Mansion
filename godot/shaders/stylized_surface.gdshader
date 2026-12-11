// Painted procedural surfaces for the mansion and the garden (VIS-B / VIS-C).
//
// One shader, several patterns, all computed in world space (triplanar by dominant
// axis), so boxes, slabs and walls of any size get the same scale without UV seams
// and without visible tiling. Each pattern has its own identity: flagstone paving,
// cobbles, wooden planks, veined marble, checker marble, terracotta tiles, plaster,
// ashlar masonry, slate roof and packed soil. Relief comes from a height value turned
// into a normal with screen-space derivatives (no normal map textures to load).
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// 0 flagstone, 1 cobble, 2 planks, 3 marble, 4 checker, 5 terracotta, 6 plaster,
// 7 ashlar, 8 slate roof, 9 soil, 10 parquet (herringbone)
uniform int pattern = 0;
uniform float scale = 1.0; // pattern size multiplier (metres)
uniform vec3 color_a : source_color = vec3(0.78, 0.74, 0.66);
uniform vec3 color_b : source_color = vec3(0.66, 0.62, 0.55);
uniform vec3 seam_color : source_color = vec3(0.42, 0.38, 0.33);
uniform vec3 accent_color : source_color = vec3(0.60, 0.56, 0.50);
uniform float seam_width = 0.03;
uniform float bump = 0.6;
uniform float roughness_base = 0.8;
uniform float specular_amount = 0.35;
uniform float variation = 1.0;
uniform float grime = 0.25; // soft darkening in seams and low noise areas

varying vec3 v_world;
varying vec3 v_wnormal;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
	float n = hash21(p);
	return vec2(n, hash21(p + n + 17.0));
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		v += a * vnoise(p);
		p = p * 2.03 + vec2(7.1, 3.7);
		a *= 0.5;
	}
	return v;
}

// Voronoi: x = distance to the cell border (approx), y = cell id hash.
vec2 voronoi(vec2 p, float jitter) {
	vec2 n = floor(p);
	vec2 f = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	vec2 best = vec2(0.0);
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 g = vec2(float(i), float(j));
			vec2 o = 0.5 + (hash22(n + g) - 0.5) * jitter;
			vec2 r = g + o - f;
			float d = dot(r, r);
			if (d < d1) {
				d2 = d1;
				d1 = d;
				best = n + g;
			} else if (d < d2) {
				d2 = d;
			}
		}
	}
	return vec2(sqrt(d2) - sqrt(d1), hash21(best));
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_wnormal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

// Picks the projection plane by the dominant normal axis.
vec2 plane_uv(out float vertical) {
	vec3 n = abs(v_wnormal);
	vertical = 0.0;
	if (n.y >= n.x && n.y >= n.z) {
		return v_world.xz;
	}
	vertical = 1.0;
	if (n.x >= n.z) {
		return vec2(v_world.z, -v_world.y);
	}
	return vec2(v_world.x, -v_world.y);
}

void fragment() {
	float vertical;
	vec2 p = plane_uv(vertical) / max(0.05, scale);
	vec3 col = color_a;
	float h = 0.5; // relief height 0..1
	float seam = 0.0; // 1 inside a seam
	float rough = roughness_base;
	float big = fbm(p * 0.35);
	float fine = vnoise(p * 9.0);

	if (pattern == 0 || pattern == 1) {
		// Flagstones (large, flat, irregular) or cobbles (small, domed).
		float cell = pattern == 0 ? 1.6 : 3.8;
		vec2 v = voronoi(p * cell + vec2(fbm(p * 1.3), fbm(p * 1.3 + 9.0)) * 0.35, 0.85);
		float w = seam_width * cell * (pattern == 0 ? 1.0 : 1.6);
		seam = 1.0 - smoothstep(w * 0.6, w * 1.6, v.x);
		float tone = v.y;
		col = mix(color_a, color_b, tone * variation);
		col = mix(col, accent_color, smoothstep(0.82, 1.0, tone) * 0.6 * variation);
		float dome = smoothstep(0.0, pattern == 0 ? 0.18 : 0.35, v.x);
		h = dome * (0.75 + fine * 0.25);
		col *= mix(0.9, 1.06, dome);
	} else if (pattern == 2 || pattern == 10) {
		vec2 q = p;
		if (pattern == 10) {
			// Herringbone parquet: rotate every other block.
			vec2 blk = floor(q / 0.6);
			if (mod(blk.x + blk.y, 2.0) > 0.5) {
				q = vec2(q.y, -q.x);
			}
		}
		float board_w = pattern == 10 ? 0.12 : 0.19;
		float row = floor(q.y / board_w);
		float len = mix(1.2, 2.4, hash21(vec2(row, 3.0)));
		if (pattern == 10) {
			len = 0.6;
		}
		float off = hash21(vec2(row, 11.0)) * len;
		float plank = floor((q.x + off) / len);
		float id = hash21(vec2(row, plank));
		float fy = fract(q.y / board_w);
		float fx = fract((q.x + off) / len);
		float sy = 1.0 - smoothstep(0.0, seam_width * 2.0, min(fy, 1.0 - fy));
		float sx = 1.0 - smoothstep(0.0, seam_width * 0.5, min(fx, 1.0 - fx));
		seam = max(sy, sx);
		float grain = fbm(vec2(q.x * 1.6, q.y * 26.0) + id * 13.0);
		float rings = sin((q.y * 40.0 + grain * 6.0) + id * 10.0) * 0.5 + 0.5;
		col = mix(color_a, color_b, id * variation);
		col = mix(col, accent_color, rings * 0.25 + grain * 0.2);
		h = 0.8 - seam * 0.6 + grain * 0.1;
		rough = roughness_base * mix(0.9, 1.05, grain);
	} else if (pattern == 3 || pattern == 4) {
		// Veined marble; 4 = checker of two marbles.
		float tile = pattern == 4 ? 0.6 : 1.2;
		vec2 t = p / tile;
		vec2 ft = fract(t);
		float edge = min(min(ft.x, 1.0 - ft.x), min(ft.y, 1.0 - ft.y));
		seam = 1.0 - smoothstep(0.0, seam_width / tile, edge);
		vec2 tid = floor(t);
		float checker = mod(tid.x + tid.y, 2.0);
		vec3 base = color_a;
		if (pattern == 4 && checker > 0.5) {
			base = color_b;
		} else if (pattern == 3) {
			base = mix(color_a, color_b, hash21(tid) * 0.5 * variation);
		}
		float turb = fbm(p * 1.4 + tid * 3.1);
		float vein = abs(sin((p.x * 1.7 + p.y * 0.9) + turb * 7.0));
		vein = 1.0 - smoothstep(0.0, 0.07, vein);
		float vein2 = 1.0 - smoothstep(0.0, 0.04, abs(sin((p.x * -0.8 + p.y * 2.3) + fbm(p * 2.7) * 9.0)));
		col = base * mix(0.95, 1.03, big);
		col = mix(col, accent_color, (vein * 0.55 + vein2 * 0.3) * variation);
		h = 1.0 - seam * 0.8;
		rough = roughness_base;
	} else if (pattern == 5) {
		float tile = 0.42;
		vec2 t = p / tile;
		vec2 ft = fract(t);
		vec2 tid = floor(t);
		float edge = min(min(ft.x, 1.0 - ft.x), min(ft.y, 1.0 - ft.y));
		seam = 1.0 - smoothstep(0.0, seam_width / tile * 1.4, edge);
		float id = hash21(tid);
		col = mix(color_a, color_b, id * variation) * mix(0.92, 1.05, fbm(p * 3.0 + id * 5.0));
		h = smoothstep(0.0, 0.12, edge);
	} else if (pattern == 6) {
		// Plaster: soft mottling and faint trowel strokes.
		float trowel = fbm(vec2(p.x * 2.0 + p.y * 0.6, p.y * 5.0));
		col = mix(color_a, color_b, smoothstep(0.35, 0.75, big) * variation);
		col *= mix(0.97, 1.02, trowel);
		h = trowel * 0.4 + fine * 0.15;
	} else if (pattern == 7) {
		// Ashlar masonry: courses of cut stone with staggered joints.
		float course = 0.34;
		float row = floor(p.y / course);
		float len = mix(0.55, 0.95, hash21(vec2(row, 1.0)));
		float off = hash21(vec2(row, 7.0)) * len;
		float blk = floor((p.x + off) / len);
		float id = hash21(vec2(row, blk));
		float fy = fract(p.y / course);
		float fx = fract((p.x + off) / len);
		float ey = min(fy, 1.0 - fy) * course;
		float ex = min(fx, 1.0 - fx) * len;
		float e = min(ex, ey);
		seam = 1.0 - smoothstep(seam_width * 0.4, seam_width, e);
		col = mix(color_a, color_b, id * variation);
		col = mix(col, accent_color, smoothstep(0.7, 1.0, fbm(p * 2.0 + id * 9.0)) * 0.5);
		h = smoothstep(0.0, 0.06, e) * (0.85 + fine * 0.15);
	} else if (pattern == 8) {
		// Slate shingles with rounded lower edges.
		float row_h = 0.22;
		float row = floor(p.y / row_h);
		float w = 0.30;
		float off = mod(row, 2.0) * 0.5 * w;
		float sx = fract((p.x + off) / w);
		float fy = fract(p.y / row_h);
		float id = hash21(vec2(row, floor((p.x + off) / w)));
		float round_edge = fy - (1.0 - sqrt(max(0.0, 1.0 - pow(abs(sx - 0.5) * 2.0, 2.0)))) * 0.25;
		seam = 1.0 - smoothstep(0.0, 0.08, min(round_edge, min(sx, 1.0 - sx) * 2.0));
		col = mix(color_a, color_b, id * variation) * mix(0.9, 1.05, fy);
		h = fy;
	} else {
		// Packed soil with pebbles.
		col = mix(color_a, color_b, big * variation);
		vec2 v = voronoi(p * 7.0, 1.0);
		float pebble = step(0.82, v.y) * smoothstep(0.02, 0.12, v.x);
		col = mix(col, accent_color, pebble * 0.7);
		h = big * 0.5 + pebble * 0.5;
	}

	// Painterly finishing: large soft value shifts and darker seams.
	col *= mix(1.0 - grime * 0.5, 1.0 + grime * 0.15, big);
	col = mix(col, seam_color, seam * 0.9);
	h -= seam * 0.6;

	// Bump from the height field (screen-space derivatives).
	vec3 dpdx = dFdx(VERTEX);
	vec3 dpdy = dFdy(VERTEX);
	float dhdx = dFdx(h);
	float dhdy = dFdy(h);
	vec3 r1 = cross(dpdy, NORMAL);
	vec3 r2 = cross(NORMAL, dpdx);
	float det = dot(dpdx, r1);
	vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
	NORMAL = normalize(abs(det) * NORMAL - grad * bump * 0.02 / max(0.05, scale));

	ALBEDO = col;
	ROUGHNESS = clamp(rough + seam * 0.15, 0.05, 1.0);
	SPECULAR = specular_amount;
	AO = mix(1.0, 0.55, seam);
	AO_LIGHT_AFFECT = 0.4;
}
