shader_type spatial;
// Workstation monitor screen (WS-MON-01). Only the "Screen" surface of the monitor uses it.
// The texture is swapped at runtime (wallpaper, last agent screenshot, live capture) without
// rebuilding the material. Wallpapers fill the screen (cover); agent frames keep their whole
// picture (contain, black bars), so nothing of a real page is cropped. Cursor, click and
// navigation marks are drawn here from real agent events only.
render_mode unshaded, cull_back, depth_draw_opaque;

uniform sampler2D screen_tex : source_color, filter_linear_mipmap, repeat_disable;
uniform vec2 tex_size = vec2(1024.0, 512.0);
// Width / height of the physical screen face (0.60 m x 0.298 m on Monitor Crell1).
uniform float screen_aspect = 2.014;
// 0 = wallpaper (cover), 1 = agent frame (contain).
uniform int content_kind = 0;
// 0 = no badge, 1 = last screenshot (not live), 2 = live capture.
uniform int freshness = 0;
uniform float power = 1.0;
uniform float brightness = 1.0;
// Discreet status line along the bottom edge (agent working / review / error).
uniform vec4 status_color : source_color = vec4(0.0);
// Cursor and click, in texture UV space (0..1, y down).
uniform vec2 cursor_uv = vec2(0.5);
uniform float cursor_alpha = 0.0;
uniform vec2 click_uv = vec2(0.5);
uniform float click_age = -1.0;
// 1 right after a navigation, fades to 0.
uniform float nav_flash = 0.0;

const vec3 CHAMPAGNE = vec3(0.773, 0.667, 0.447);
const vec3 AMBER = vec3(0.851, 0.643, 0.255);

vec2 content_uv(vec2 uv, out float inside) {
	float tex_aspect = tex_size.x / max(tex_size.y, 1.0);
	float r = tex_aspect / max(screen_aspect, 0.01);
	vec2 t = uv;
	if (content_kind == 0) {
		if (r > 1.0) { t.x = 0.5 + (uv.x - 0.5) / r; } else { t.y = 0.5 + (uv.y - 0.5) * r; }
	} else {
		if (r > 1.0) { t.y = 0.5 + (uv.y - 0.5) * r; } else { t.x = 0.5 + (uv.x - 0.5) / r; }
	}
	inside = (t.x >= 0.0 && t.x <= 1.0 && t.y >= 0.0 && t.y <= 1.0) ? 1.0 : 0.0;
	return t;
}

void fragment() {
	float inside;
	vec2 t = content_uv(UV, inside);
	vec3 col = texture(screen_tex, clamp(t, vec2(0.0), vec2(1.0))).rgb * inside;
	col *= brightness;

	// Cursor and click marks (texture pixel space keeps them round on any frame size).
	vec2 px = t * tex_size;
	float unit = max(tex_size.x, tex_size.y) / 100.0;
	if (cursor_alpha > 0.0) {
		float d = length(px - cursor_uv * tex_size) / unit;
		float dot_fill = 1.0 - smoothstep(0.55, 0.75, d);
		float outline = (1.0 - smoothstep(0.75, 1.05, d)) - dot_fill;
		col = mix(col, vec3(0.03), outline * cursor_alpha);
		col = mix(col, CHAMPAGNE, dot_fill * cursor_alpha);
	}
	if (click_age >= 0.0 && click_age < 0.7) {
		float k = click_age / 0.7;
		float radius = mix(0.8, 3.2, k);
		float d = length(px - click_uv * tex_size) / unit;
		float ring = 1.0 - smoothstep(0.0, 0.35, abs(d - radius));
		col = mix(col, CHAMPAGNE, ring * (1.0 - k));
	}
	// Navigation: a thin champagne line across the top that fades out.
	if (nav_flash > 0.0) {
		float bar = 1.0 - step(0.012, UV.y);
		col = mix(col, CHAMPAGNE, bar * nav_flash);
	}
	// Status line along the bottom edge.
	if (status_color.a > 0.0) {
		float line = step(0.985, UV.y);
		col = mix(col, status_color.rgb, line * status_color.a);
	}
	// Freshness badge in the top-right corner: amber = last screenshot, champagne = live.
	if (freshness > 0) {
		vec2 c = vec2(0.965, 0.07);
		vec2 q = (UV - c) * vec2(screen_aspect, 1.0);
		float dot_mask = 1.0 - smoothstep(0.018, 0.024, length(q));
		vec3 badge = freshness == 2 ? CHAMPAGNE : AMBER;
		col = mix(col, badge, dot_mask);
	}
	ALBEDO = col * power;
}
