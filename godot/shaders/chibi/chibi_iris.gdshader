shader_type spatial;
// Iris disc of the sculpted eye. The art is painted in teal; `tint` turns its hue and
// saturation towards the colour of the character and keeps the highlights white.
render_mode cull_disabled, diffuse_lambert, specular_disabled, shadows_disabled;

uniform sampler2D art : source_color, filter_linear_mipmap_anisotropic;
uniform vec3 tint : source_color = vec3(0.028, 0.423, 0.347);
uniform vec3 tint_right : source_color = vec3(0.028, 0.423, 0.347); // her right eye, on the second UV tile
const vec3 ART_TINT = vec3(0.028, 0.423, 0.347); // 2fae9f, linear

vec3 to_hsv(vec3 c) {
	vec4 p = mix(vec4(c.bg, -1.0, 2.0 / 3.0), vec4(c.gb, 0.0, -1.0 / 3.0), step(c.b, c.g));
	vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
	float d = q.x - min(q.w, q.y);
	return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-6)), d / (q.x + 1e-6), q.x);
}

vec3 to_rgb(vec3 c) {
	vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
	return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

void fragment() {
	vec3 col = textureGrad(art, fract(UV), dFdx(UV), dFdy(UV)).rgb;
	vec3 h = to_hsv(col);
	vec3 want = to_hsv(UV.x > 1.0 ? tint_right : tint);
	vec3 base = to_hsv(ART_TINT);
	// far from teal the hue swing of the art (blue to green) would read as a second colour
	float turn = abs(fract(want.x - base.x + 0.5) - 0.5);
	h.x = fract(want.x + (h.x - base.x) * mix(1.0, 0.3, smoothstep(0.08, 0.35, turn)) + 1.0);
	h.y = clamp(h.y * want.y / base.y, 0.0, 1.0);
	ALBEDO = to_rgb(h);
	ROUGHNESS = 1.0;
}

void light() {
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * 0.85 / PI;
}
