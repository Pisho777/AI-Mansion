shader_type spatial;
// Universal body and head. UV2.x carries the body region (rig_contract.json, body_regions):
// clothes hide regions (no clipping) or paint them (underlayer, socks, tights).
render_mode cull_back, diffuse_lambert, specular_disabled;
#include "res://shaders/chibi/chibi_cel.gdshaderinc"

uniform vec3 skin_color : source_color = vec3(1.0, 0.89, 0.84);
uniform vec3 blush_color : source_color = vec3(0.96, 0.45, 0.45);
uniform float blush : hint_range(0.0, 1.0) = 0.35;
uniform int hide_mask = 0;
uniform vec4 region_paint[16];
uniform vec4 lids = vec4(0.0); // smile left, right, blink left, right: they lift the cheek

void fragment() {
	int region = int(floor(UV2.x * 16.0));
	if (((hide_mask >> region) & 1) == 1) {
		discard;
	}
	vec3 col = skin_color;
	if (region >= 14) {
		vec2 p = vec2(abs(UV.x - 0.5), 1.5 - UV.y); // face metres (x, height)
		float front = 1.0 - UV2.y;
		if (region == 14) {
			vec2 lift = (COLOR.rg - 0.5) * 0.2;
			p.y += UV.x > 0.5 ? dot(lift, lids.xz) : dot(lift, lids.yw);
			float cheek = 1.0 - smoothstep(0.35, 1.0, length((p - vec2(0.118, 0.868)) / vec2(0.036, 0.022)));
			col = mix(col, blush_color, cheek * front * blush);
			float nose = 1.0 - smoothstep(0.2, 1.0, length((p - vec2(0.0, 0.874)) / vec2(0.008, 0.006)));
			col = mix(col, blush_color, nose * front * 0.30);
		} else {
			// UV.x of the ear is how deep the point lies inside the shell
			col = mix(col, blush_color, smoothstep(0.25, 0.75, UV.x) * 0.34);
		}
	} else {
		vec4 paint = region_paint[region];
		col = mix(col, paint.rgb, paint.a);
	}
	ALBEDO = col;
	ROUGHNESS = 0.9;
}
