"""Run with blender -b dist/TR-808.blend -P tr808/model/verify.py."""
import bpy

scene = bpy.context.scene
assert scene.camera and len(bpy.data.cameras) == 4
assert len(scene.objects) > 650
assert bpy.data.images['TR-808 · panel legends'].packed_file
assert any(font.packed_file for font in bpy.data.fonts)
assert not any(o.hide_render for o in scene.objects if o.type == 'FONT')
assert len([o for o in scene.objects if o.name.startswith('Step ') and o.type == 'EMPTY']) == 16
print('Verified editable assembly, packed silk, font and cameras:',len(scene.objects),'objects')
