// Painted rugs (VIS-C): field, two borders, a gold line, a central medallion and
// corner motifs, with a soft wool texture. Drawn in the rug's own space, so any rug
// size keeps the same proportions. `half_size` is set per instance by MansionArchitecture.
shader_type spatial;
render_mode diffuse_burley;

instance uniform vec2 half_size = vec2(1.0, 1.0);
uniform vec3 field_color : source_color = vec3(0.50, 0.12, 0.17);
uniform vec3 border_color : source_color = vec3(0.30, 0.07, 0.10);
uniform vec3 trim_color : source_color = vec3(0.86, 0.68, 0.30);
uniform vec3 motif_color : source_color = vec3(0.16, 0.24, 0.42);
uniform float roughness_value = 0.97; // 0.3 for a polished marble inlay
uniform float fibre = 1.0; // 0 for stone inlays

varying vec2 v_local;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	v_local = VERTEX.xz;
}

void fragment() {
	vec2 hs = max(half_size, vec2(0.1));
	vec2 q = v_local; // metres from the centre
	vec2 a = abs(q);
	float edge = min(hs.x - a.x, hs.y - a.y); // distance to the rug edge (m)
	vec3 col = field_color;
	// Outer border band with a repeating diamond motif.
	float band = 1.0 - step(0.30, edge);
	float along = (a.x > hs.x - 0.30) ? q.y : q.x;
	float diamond = abs(fract(along * 2.2) - 0.5) + abs(clamp((edge - 0.15) / 0.12, -1.0, 1.0)) * 0.5;
	col = mix(col, border_color, band);
	col = mix(col, motif_color, band * (1.0 - smoothstep(0.30, 0.36, diamond)));
	// Gold lines on both sides of the border.
	float line1 = 1.0 - smoothstep(0.0, 0.02, abs(edge - 0.32));
	float line2 = 1.0 - smoothstep(0.0, 0.015, abs(edge - 0.05));
	col = mix(col, trim_color, max(line1, line2));
	// Central medallion (ellipse scaled to the rug) with a gold ring.
	vec2 m = q / (hs * vec2(0.42, 0.42));
	float r = length(m);
	float petals = 0.12 * cos(atan(m.y, m.x) * 8.0);
	col = mix(col, border_color, 1.0 - smoothstep(0.62 + petals, 0.66 + petals, r));
	col = mix(col, trim_color, (1.0 - smoothstep(0.02, 0.05, abs(r - 0.66 - petals))) * step(0.05, edge));
	col = mix(col, motif_color, 1.0 - smoothstep(0.24, 0.28, r));
	col = mix(col, trim_color, 1.0 - smoothstep(0.08, 0.11, r));
	// Corner quarter-medallions.
	vec2 c = (a - (hs - vec2(0.30))) / 0.55;
	float cr = length(c);
	col = mix(col, motif_color, (1.0 - smoothstep(0.45, 0.5, cr)) * step(0.30, edge));
	// Wool: fine fibre noise and gentle wear in the middle.
	float wool = vnoise(q * 60.0) * 0.5 + vnoise(q * 140.0) * 0.5;
	col *= mix(1.0 - 0.10 * fibre, 1.0 + 0.04 * fibre, wool);
	col *= mix(1.0, 0.94, smoothstep(0.6, 0.0, length(q / hs)) * vnoise(q * 3.0));
	ALBEDO = col;
	ROUGHNESS = roughness_value;
	SPECULAR = mix(0.5, 0.15, fibre);
	BACKLIGHT = col * 0.05 * fibre;
}
