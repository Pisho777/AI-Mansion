shader_type canvas_item;

// Screen-space frosted blur rendered strictly inside CommandCenterOverlay._blur_panel
// (clipped to Electron's Central window bounds — never fullscreen) so 3D world geometry
// behind the transparent AI MANSION panel softens cleanly while the game outside stays sharp.
uniform sampler2D SCREEN_TEXTURE : hint_screen_texture, filter_linear_mipmap;
uniform float blur_lod : hint_range(0.0, 4.0) = 2.6;
uniform float blur_radius : hint_range(0.0, 6.0) = 2.4;
uniform vec4 tint_color : source_color = vec4(0.031, 0.035, 0.047, 0.26);

void fragment() {
	vec2 px = SCREEN_PIXEL_SIZE * blur_radius;
	vec3 acc = textureLod(SCREEN_TEXTURE, SCREEN_UV, blur_lod).rgb * 0.24;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2( px.x,  0.0), blur_lod).rgb * 0.12;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2(-px.x,  0.0), blur_lod).rgb * 0.12;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2( 0.0,  px.y), blur_lod).rgb * 0.12;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2( 0.0, -px.y), blur_lod).rgb * 0.12;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2( px.x,  px.y), blur_lod).rgb * 0.07;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2(-px.x,  px.y), blur_lod).rgb * 0.07;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2( px.x, -px.y), blur_lod).rgb * 0.07;
	acc += textureLod(SCREEN_TEXTURE, SCREEN_UV + vec2(-px.x, -px.y), blur_lod).rgb * 0.07;
	vec3 mixed = mix(acc, tint_color.rgb, tint_color.a);
	COLOR = vec4(mixed, 1.0);
}
