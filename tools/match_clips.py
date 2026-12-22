# blender -b --factory-startup -P tools/match_clips.py -- <folder with the Mixamo .fbx files> <heroes folder> <out.json> [all]
# Bakes Mixamo soccer clips as world-space rotations away from each source rig's rest pose (glTF axes, 30 fps).
# src/render/clips.ts turns them into animation clips for any Mixamo-named skeleton.
import bpy, sys, os, json, base64, glob, numpy as np
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]; src,heroes,out=args[:3]
# name: (file, first s, last s, horizontal travel kept, loop)   -- 'hero:<file>:<action>' reads a hero's own clip
CLIPS=json.load(open(os.path.join(os.path.dirname(__file__),'match_clips.json')))
if args[3:]==['all']: CLIPS={os.path.basename(f)[:-4]:[os.path.basename(f),0,99,1,0] for f in glob.glob(src+'/*.fbx') if 'X Bot' not in f}
BONES=['Hips','Spine','Spine1','Spine2','Neck','Head']+[s+b for s in('Left','Right') for b in('Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase')]
CHILD={'Arm':'ForeArm','ForeArm':'Hand','UpLeg':'Leg','Leg':'Foot'}
key=lambda n:n.split(':')[-1].replace('mixamorig','')
yup=lambda q:(q.x,q.z,-q.y,q.w)
b64=lambda x,s:base64.b64encode((np.array(x)*s).round().astype('<i2').tobytes()).decode()
def limb(p,n):
    k=next((k for k in('ForeArm','UpLeg','Arm','Leg') if n.endswith(k)),None)
    return (p[n[:-len(k)]+CHILD[k]]-p[n]).normalized() if k else None
res={'bones':BONES,'clips':{}}; sc=bpy.context.scene; sc.render.fps=30
for name,(f,t0,t1,travel,loop) in CLIPS.items():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    for a in list(bpy.data.actions): bpy.data.actions.remove(a)
    if f.startswith('hero:'):
        _,h,act=f.split(':'); bpy.ops.import_scene.gltf(filepath=os.path.join(heroes,h+'.glb')); rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
        for t in rig.animation_data.nla_tracks: t.mute=True
        a=next(a for a in bpy.data.actions if a.name.startswith(act)); rig.animation_data.action=a
        if hasattr(rig.animation_data,'action_slot') and a.slots: rig.animation_data.action_slot=a.slots[0]
    else:
        bpy.ops.import_scene.fbx(filepath=os.path.join(src,f)); rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
    mw=rig.matrix_world; rb={key(b.name):b for b in rig.data.bones}; pb={key(b.name):b for b in rig.pose.bones}
    rq={n:(mw@rb[n].matrix_local).to_quaternion() for n in BONES}; rp={n:mw@rb[n].head_local for n in BONES}
    a,b=map(int,rig.animation_data.action.frame_range); a,b=max(a,a+round(t0*30)),min(b,a+round(t1*30)); Q=[];H=[];F=[]
    for fr in range(a,b+1):
        sc.frame_set(fr); mw=rig.matrix_world
        Q.append([yup((mw@pb[n].matrix).to_quaternion()@rq[n].inverted()) for n in BONES]); H.append(mw@pb['Hips'].matrix.translation)
        F.append([(mw@pb[s+'Foot'].matrix.translation).z for s in('Left','Right')])
    n=len(Q); legl=(rp['LeftUpLeg']-rp['LeftLeg']).length+(rp['LeftLeg']-rp['LeftFoot']).length; az=rp['LeftFoot'].z
    d=H[-1]-H[0]; hip=[]
    for i,h in enumerate(H):
        p=h-H[0]-(Vector() if travel else d*(i/max(1,n-1))); hip.append([p.x/legl,(h.z-az)/legl,-p.y/legl]) # in leg lengths, so any body size fits
    dirs={k:[round(c,4) for c in (v.x,v.z,-v.y)] for k in BONES if (v:=limb(rp,k))}
    speed=Vector((d.x,d.y)).length/legl/((n-1)/30)
    res['clips'][name]={'n':n,'loop':loop,'speed':round(speed,3),'dirs':dirs,'q':b64(Q,32767),'hips':b64(hip,8000)}
    print('CLIP %-28s %.2fs speed %.2f legs/s travel x%.2f fwd%.2f hip %.2f..%.2f'%(name,(n-1)/30,speed,d.x/legl,-d.y/legl,min(h[1] for h in hip),max(h[1] for h in hip)))
json.dump(res,open(out,'w'),separators=(',',':')); print('SIZE',os.path.getsize(out)//1024,'KB')
