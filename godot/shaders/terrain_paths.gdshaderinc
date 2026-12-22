// Procedural paths on the ground (PATH-PROC-01). See path_network.gd for the map.
//
// Include it in a ground shader and call tp_paths() with the colour of the lawn. Nothing is
// blurred: near the edge each stone, as a whole, stays, shrinks or gives its place to the
// grass, so the limit is irregular and the stones keep their outline. Include
// painted_lawn.gdshaderinc first (noise).

const int TP_ROWS = 7;

uniform sampler2D path_map : filter_linear, repeat_disable, hint_default_black;
uniform sampler2D path_map_ids : filter_nearest, repeat_disable, hint_default_black;
uniform vec4 path_map_rect = vec4(0.0, 0.0, 0.0, 0.0); // corner xz, size xz; size 0 = no paths
uniform sampler2DArray path_shape : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray path_relief : filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec4 path_styles[168];

vec2 tp_uv(vec2 xz) {
	return (xz - path_map_rect.xy) / path_map_rect.zw;
}

// One material over the ground. `d` metres inside the paving, `slot` 0 hard, 1 soft.
void tp_layer(vec2 xz, vec2 dx, vec2 dy, float d, int id, int slot, vec3 lawn, float wander,
		inout vec3 col, inout vec2 tilt, inout float rough, inout float paved) {
	int o = id * TP_ROWS;
	vec4 a = path_styles[o];
	vec4 e = path_styles[o + 1];
	vec4 g = path_styles[o + 2];
	float c = cos(a.z);
	float s = sin(a.z);
	mat2 turn = mat2(vec2(c, s), vec2(-s, c));
	float to_uv = 1.0 / (a.y * g.x);
	vec2 uv = turn * xz * to_uv;
	vec2 gx = turn * dx * to_uv;
	vec2 gy = turn * dy * to_uv;
	vec4 shape = textureGrad(path_shape, vec3(uv, a.x), gx, gy);
	vec4 relief = textureGrad(path_relief, vec3(uv, a.x), gx, gy);
	float soft = e.x;
	vec3 base = mix(path_styles[o + 3].rgb, path_styles[o + 4].rgb, shape.g * g.y);
	base = mix(base, path_styles[o + 6].rgb, smoothstep(0.80, 1.0, shape.g) * 0.6 * g.y);
	float big = pl_noise(xz * 0.33 + 5.0);
	base *= mix(0.86, 1.07, big) * mix(0.93, 1.05, relief.b);
	vec3 seam = path_styles[o + 5].rgb * mix(0.85, 1.1, relief.b);
	vec3 moss = mix(lawn * 0.80, vec3(0.105, 0.155, 0.030), 0.45);
	float k;
	vec3 mine;
	if (g.z > 0.5) {
		// Loose ground: the grass creeps in along the bumps of the earth.
		k = smoothstep(-soft, soft, d + (shape.r - 0.5) * soft * 2.0 + (wander - 0.5) * e.y * 1.3);
		mine = mix(seam, base, smoothstep(0.15, 0.75, shape.r));
		mine = mix(moss, mine, smoothstep(0.25, 0.85, k));
	} else {
		vec2 centre = xz + transpose(turn) * ((shape.ba * 2.0 - 1.0) * a.y);
		vec4 there = textureLod(path_map, tp_uv(centre), 0.0);
		float dc = slot == 0 ? there.r : there.g;
		// Everything here is read at the centre, so a stone stays or goes as a whole.
		float own = pl_noise(centre * 1.7);
		float stay = smoothstep(-soft * 0.5, soft * 0.5, dc + (shape.g - 0.5) * 0.9 * e.y * a.y + (own - 0.5) * 0.6 * e.y);
		// Joints open towards the edge, and a stone about to leave shrinks first.
		float open = 1.0 - smoothstep(0.0, soft + 0.55, dc);
		float joint = a.w * (1.0 + open * e.z * 2.2) + (1.0 - stay) * 0.30;
		float px = clamp(length(gx) * g.x * 1.4, 0.02, 0.5);
		float stone = smoothstep(joint - px * 0.5, joint + px * 0.5 + 0.025, shape.r) * step(0.30, stay);
		// What fills the joints: sand in the middle, moss and then lawn by the edge.
		float edge = d + (wander - 0.5) * 0.5;
		vec3 fill = mix(moss, seam, smoothstep(0.05, 0.35 + e.z * 1.3, edge));
		float ground = smoothstep(-soft * 0.9, soft * 0.35, edge);
		mine = mix(fill, base * mix(0.90, 1.05, smoothstep(joint, joint + 0.22, shape.r)), stone);
		k = max(stone, ground * mix(1.0, 0.75, open));
		relief.rg = mix(vec2(0.5), relief.rg, stone);
	}
	col = mix(col, mine, k);
	tilt = mix(tilt, transpose(turn) * (relief.rg - 0.5) * e.w, k);
	rough = mix(rough, 0.86, k);
	paved = max(paved, k);
}

// Lays the paths over a lawn colour. `tilt` is the slope to add to the normal (world xz).
// Returns how much of the point is paved.
float tp_paths(vec2 xz, inout vec3 col, inout vec2 tilt, inout float rough) {
	if (path_map_rect.z <= 0.0) {
		return 0.0;
	}
	vec2 dx = dFdx(xz);
	vec2 dy = dFdy(xz);
	vec2 uv = tp_uv(xz);
	vec4 m = textureLod(path_map, uv, 0.0);
	float paved = 0.0;
	if (max(m.r, m.g) < -1.6 || uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) {
		return 0.0;
	}
	vec3 lawn = col;
	float wander = pl_noise(xz * 1.7) * 0.65 + pl_noise(xz * 5.3 + 9.0) * 0.35;
	// Where two styles meet, the change wanders instead of following the texels.
	vec4 ids = textureLod(path_map_ids, uv + (vec2(wander, pl_noise(xz * 2.3 + 31.0)) - 0.5) * 1.3 / path_map_rect.zw, 0.0);
	if (m.g > -1.6) {
		tp_layer(xz, dx, dy, m.g, int(ids.a + 0.5), 1, lawn, wander, col, tilt, rough, paved);
	}
	if (m.r > -1.6) {
		tp_layer(xz, dx, dy, m.r, int(ids.b + 0.5), 0, lawn, wander, col, tilt, rough, paved);
	}
	return paved;
}
