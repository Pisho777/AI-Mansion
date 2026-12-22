// Ground of the world map (PATH-PROC-01): the river bank ground (river_bank.gdshader) with
// procedural paths, on one continuous surface. Expensive parts are skipped where unused.
// UV.x = height above the river beside this point (m), UV.y = metres from the shoreline.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/painted_lawn.gdshaderinc"
#include "res://shaders/terrain_paths.gdshaderinc"

// Openings for pools and basements: xz from, xz to. Exact, whatever the mesh is.
uniform vec4 holes[24];
uniform int hole_count = 0;

varying vec3 v_world;
varying vec3 v_n;

vec2 cell(vec2 p, out float id) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	float d1 = 9.0;
	float d2 = 9.0;
	id = 0.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			float h = pl_hash21(i + g);
			float d = length(g + 0.5 + (vec2(h, fract(h * 61.7)) - 0.5) * 0.7 - f);
			if (d < d1) {
				d2 = d1;
				d1 = d;
				id = h;
			} else if (d < d2) {
				d2 = d;
			}
		}
	}
	return vec2(d1, d2);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_n = NORMAL;
}

void fragment() {
	vec2 xz = v_world.xz;
	for (int i = 0; i < hole_count; i++) {
		if (all(greaterThan(xz, holes[i].xy)) && all(lessThan(xz, holes[i].zw))) {
			discard;
		}
	}
	float above = UV.x;
	float sunny;
	vec3 lawn = pl_lawn_color(xz, sunny) * 0.84;
	lawn *= 0.88 + pl_streaks(xz * 2.4) * 0.26;
	float n = pl_fbm(xz * 1.3);

	// Pebbles of several greys and ochres over sand.
	float edge = above + (n - 0.5) * 0.34;
	vec3 col = lawn;
	if (edge < 0.36) {
		float id;
		vec2 c = cell(xz * 4.2, id);
		float stone = smoothstep(0.03, 0.16, c.y - c.x);
		vec3 sand = mix(vec3(0.52, 0.41, 0.25), vec3(0.66, 0.56, 0.38), n);
		vec3 peb = mix(vec3(0.33, 0.34, 0.34), vec3(0.62, 0.55, 0.44), fract(id * 7.0)) * (1.12 - c.x * 0.55);
		vec3 bed = mix(sand * 0.72, peb, stone * step(0.35, id + n * 0.4));
		// Sand on the shore, moss above it, then lawn; every limit wanders.
		col = mix(bed, mix(sand, vec3(0.30, 0.36, 0.14), smoothstep(0.10, 0.24, edge)), smoothstep(0.02, 0.10, edge));
		col = mix(col, lawn, smoothstep(0.20, 0.36, edge));
	}

	// Rock on the steep parts: uneven layers with cracks and moss on the ledges.
	float steep = smoothstep(0.80, 0.62, v_n.y + (n - 0.5) * 0.16);
	if (steep > 0.0) {
		float layer = pl_noise(vec2(v_world.y * 3.4 + n * 1.6, dot(xz, vec2(0.35, 0.22))));
		vec3 rock = mix(vec3(0.30, 0.29, 0.30), vec3(0.56, 0.50, 0.42), layer);
		vec2 face = vec2(dot(xz, vec2(1.0, 0.8)), v_world.y * 1.25 + n * 0.4);
		float rid;
		vec2 rc = cell(face * 1.35, rid);
		rock *= (0.72 + 0.34 * pl_noise(face * 5.0)) * mix(0.80, 1.10, rid) * mix(0.42, 1.0, smoothstep(0.02, 0.14, rc.y - rc.x));
		rock = mix(rock, vec3(0.27, 0.36, 0.14), smoothstep(0.55, 0.75, pl_fbm(xz * 0.9 + v_world.y)) * 0.7);
		col = mix(col, rock, steep);
	}
	vec2 tilt = vec2(0.0);
	float rough = 0.95;
	float paved = tp_paths(xz, col, tilt, rough);
	NORMAL = normalize(NORMAL - (VIEW_MATRIX * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);

	// Wet band: dark and shiny just above the waterline, higher after each swell.
	float side = 0.05 + 0.03 * sin(TIME * 1.9 - dot(xz, vec2(0.9, 0.7)));
	float wet = smoothstep(side + 0.12, side, above + (n - 0.5) * 0.10);
	col *= mix(1.0, 0.62, wet);
	ALBEDO = col;
	ROUGHNESS = mix(rough, 0.35, wet * step(0.0, above));
	SPECULAR = mix(0.05 + 0.15 * paved, 0.45, wet * step(0.0, above));
}

void light() {
	float cloud = LIGHT_IS_DIRECTIONAL ? pl_cloud(v_world.xz) : 0.0;
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, cloud, 0.0, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
