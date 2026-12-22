# blender -b --factory-startup -P tools/match_models.py -- <in.glb> <out.glb> <triangles> <texture px> [mesh names to drop, comma separated]
# Light copies for the match: ten players share the screen there, so each one gets fewer triangles, smaller textures and no clips.
import bpy, sys
src,out,tris,px,*drop=sys.argv[sys.argv.index('--')+1:]; tris=int(tris); px=int(px); drop=drop[0].split(',') if drop else []
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(); bpy.ops.import_scene.gltf(filepath=src)
rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
for o in list(bpy.data.objects):
    if o.type=='MESH' and (o.name.split('.')[0] in drop or not any(m.type=='ARMATURE' for m in o.modifiers)): bpy.data.objects.remove(o)
if rig.animation_data: rig.animation_data_clear()
for b in rig.pose.bones: b.matrix_basis.identity()
ms=[o for o in bpy.data.objects if o.type=='MESH']; count=lambda o:sum(len(p.vertices)-2 for p in o.data.polygons); total=sum(map(count,ms))
for o in ms:
    bpy.context.view_layer.objects.active=o; m=o.modifiers.new('d','DECIMATE'); m.ratio=min(1,tris/total); m.use_collapse_triangulate=True
    while o.modifiers[0]!=m: bpy.ops.object.modifier_move_up(modifier='d')
    bpy.ops.object.modifier_apply(modifier='d')
# one mesh per character, and one material for every skin part that shares a texture: fewer draw calls
bpy.ops.object.select_all(action='DESELECT')
for o in ms: o.select_set(True)
bpy.context.view_layer.objects.active=ms[0]
if len(ms)>1: bpy.ops.object.join()
o=bpy.context.view_layer.objects.active; ms=[o]; same={'Human.lips','Human.fingernails','Human.ears'}; names=[m.name.split('.0')[0] for m in o.data.materials]
if 'Human.body' in names:
    b=names.index('Human.body')
    for p in o.data.polygons:
        if names[p.material_index] in same: p.material_index=b
bpy.ops.object.material_slot_remove_unused()
for i in bpy.data.images:
    if i.size[0]>px: i.scale(px,max(1,round(i.size[1]*px/i.size[0])))
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_animations=False,export_image_format='WEBP',export_image_quality=82,export_skins=True,export_tangents=False)
print('MODEL',out,total,'->',sum(map(count,ms)))
