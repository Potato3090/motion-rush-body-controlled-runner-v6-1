"""Rebuild the editable North Quay runner and its baked glTF actions in Blender."""
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art/motion-rush-transit.blend"))
source_objects = list(bpy.context.scene.objects)
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()

HEIGHT = 1.72
TORSO = 1.90
NECK = 3.32
HEAD = 3.53
THIGH = .80
SHIN = .72

vertices, faces, smooth, slots, skin = [], [], [], [], []
materials = []


def smoothstep(start, end, value):
    t = min(1., max(0., (value - start) / (end - start)))
    return t * t * (3 - 2 * t)


def pair(bottom, top, amount):
    return {bone: value for bone, value in ((bottom, 1 - amount), (top, amount)) if value > 1e-6}


def transfer(section, origin, weight, transform=None, skip=None):
    root = bpy.data.objects["avatar-" + section]
    inverse = root.matrix_world.inverted()
    for source in root.children_recursive:
        if source.type != "MESH" or (skip and source.name.startswith(skip)):
            continue
        obj = source.evaluated_get(depsgraph)
        mesh = obj.to_mesh()
        matrix = inverse @ source.matrix_world
        start = len(vertices)
        for vertex in mesh.vertices:
            local = matrix @ vertex.co
            position = (transform(local.copy(), source.name) if transform else local) + Vector(origin)
            vertices.append(position)
            skin.append(weight(position, local, source.name))
        for poly in mesh.polygons:
            material = bpy.data.materials[mesh.materials[poly.material_index].name]
            if material not in materials:
                materials.append(material)
            faces.append(tuple(start + i for i in poly.vertices))
            slots.append(materials.index(material))
            smooth.append(poly.use_smooth)
        obj.to_mesh_clear()


def torso_weight(position, _local, _name):
    height = position.z
    if height < 2.15:
        return pair("Hips", "Spine", smoothstep(1.87, 2.15, height))
    return pair("Spine", "Chest", smoothstep(2.15, 2.80, height))


def shoulder_weight(side):
    def weight(position, local, _name):
        # The sleeve cap follows the chest at the seam and the upper arm at its outer edge.
        amount = smoothstep(-.21, .16, -local.z + abs(position.x) * .70 - .45)
        if local.z < -.60:
            return pair("UpperArm." + side, "Forearm." + side, smoothstep(.60, .94, -local.z))
        return pair("Chest", "UpperArm." + side, amount)
    return weight


def neck_shape(local, name):
    if name.startswith("Short neck"):
        local.z -= .04 * (1 - smoothstep(-.09, .18, local.z))
        local.x *= .90
    return local


transfer("pelvis", (0, 0, HEIGHT), lambda *_: {"Hips": 1})
transfer("torso", (0, 0, TORSO), torso_weight)
transfer("head", (0, .018, 3.27),
         lambda pos, _local, name: pair("Neck", "Head", smoothstep(3.35, 3.48, pos.z))
         if name.startswith("Short neck") else {"Head": 1}, neck_shape)

for side, sign in (("L", 1), ("R", -1)):
    shoulder = Vector((sign * .606, 0, 3.005))
    arm_splay = Quaternion((0, 1, 0), -sign * .095)
    elbow = shoulder + arm_splay @ Vector((0, 0, -.76))
    arm_shape = lambda local, _name: arm_splay @ local
    transfer("shoulder", shoulder, shoulder_weight(side), arm_shape)

    def forearm_weight(_position, local, _name):
        if local.z > -.17:
            return pair("UpperArm." + side, "Forearm." + side, smoothstep(-.17, .18, -local.z))
        return pair("Forearm." + side, "Hand." + side, smoothstep(.46, .64, -local.z))

    transfer("elbow", elbow, forearm_weight, arm_shape)
    hip = (sign * .31, 0, HEIGHT)
    knee = (hip[0], 0, HEIGHT - THIGH)
    ankle = (hip[0], 0, HEIGHT - THIGH - SHIN)

    def leg_weight(_position, local, _name):
        depth = -local.z
        if depth < .48:
            return pair("Hips", "Thigh." + side, smoothstep(-.09, .40, depth))
        if depth < 1.20:
            return pair("Thigh." + side, "Shin." + side, smoothstep(.57, 1.02, depth))
        return pair("Shin." + side, "Foot." + side, smoothstep(1.37, 1.61, depth))

    def shin_detail_weight(position, _local, name):
        return leg_weight(position, position - Vector(hip), name)

    def shoe_weight(_position, local, _name):
        return pair("Foot." + side, "Toe." + side, smoothstep(.26, .48, local.y))

    # Carry the same fabric surface across the joint with extra rings on both
    # sides of the kneecap so the garment compresses without a hard cuff.
    textile = bpy.data.materials["Technical indigo textile"]
    if textile not in materials:
        materials.append(textile)
    fabric_slot = materials.index(textile)
    leg_start = len(vertices)
    segments = 20
    rings = (
        (.13, -.025, .206, .193), (-.03, -.012, .210, .195), (-.18, -.012, .202, .184),
        (-.37, -.014, .190, .173), (-.56, -.010, .175, .158), (-.67, .001, .155, .150),
        (-.75, .010, .149, .151), (-.82, .016, .151, .152), (-.89, .010, .160, .150),
        (-1.01, -.004, .158, .147), (-1.18, -.005, .145, .136),
        (-1.37, .007, .120, .121), (-1.49, .018, .103, .111), (-1.54, .017, .102, .107),
    )
    for level, center, width, depth in rings:
        for index in range(segments):
            theta = index * 2 * pi / segments
            local = Vector((width * cos(theta), center + depth * sin(theta), level))
            position = Vector(hip) + local
            vertices.append(position)
            skin.append(leg_weight(position, local, "Trouser leg"))
    for row in range(len(rings) - 1):
        for index in range(segments):
            a = leg_start + row * segments + index
            b = leg_start + row * segments + (index + 1) % segments
            faces.append((a, a + segments, b + segments, b))
            slots.append(fabric_slot)
            smooth.append(True)
    transfer("hip", hip, leg_weight, skip="Tapered nylon trouser thigh")
    transfer("knee", knee, shin_detail_weight, skip="Shaped trouser calf")
    transfer("ankle", ankle, shoe_weight)

# Remove the gallery from this derived file. The transit source remains unchanged.
for obj in source_objects:
    bpy.data.objects.remove(obj, do_unlink=True)

scene = bpy.context.scene
scene.name = "North Quay | Runner"
for collection in list(scene.collection.children):
    bpy.data.collections.remove(collection)
character = bpy.data.collections.new("Courier | Character Rig")
scene.collection.children.link(character)
scene.render.fps = 60
scene.frame_start = 1
armature = bpy.data.armatures.new("North Quay runner skeleton")
rig = bpy.data.objects.new("North Quay Runner", armature)
character.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
rig.show_in_front = True
bpy.ops.object.mode_set(mode="EDIT")


def bone(name, head, tail, parent=None, deform=True):
    edit = armature.edit_bones.new(name)
    edit.head, edit.tail, edit.use_deform = head, tail, deform
    if parent:
        edit.parent = armature.edit_bones[parent]
    return edit


bone("Root", (0, 0, 0), (0, 0, .45), deform=False)
bone("Hips", (0, 0, HEIGHT), (0, 0, 2.05), "Root")
bone("Spine", (0, 0, 2.05), (0, 0, 2.65), "Hips")
bone("Chest", (0, 0, 2.65), (0, 0, NECK), "Spine")
bone("Neck", (0, .015, NECK), (0, .022, HEAD), "Chest")
bone("Head", (0, .022, HEAD), (0, .022, 4.04), "Neck")
for side, sign in (("L", 1), ("R", -1)):
    shoulder = Vector((sign * .606, 0, 3.005))
    arm_splay = Quaternion((0, 1, 0), -sign * .095)
    elbow = shoulder + arm_splay @ Vector((0, 0, -.76))
    wrist = elbow + arm_splay @ Vector((0, 0, -.56))
    hip = Vector((sign * .31, 0, HEIGHT))
    knee = hip - Vector((0, 0, THIGH))
    ankle = knee - Vector((0, 0, SHIN))
    ball = ankle + Vector((0, .32, -.21))
    bone("UpperArm." + side, shoulder, elbow, "Chest")
    bone("Forearm." + side, elbow, wrist, "UpperArm." + side)
    bone("Hand." + side, wrist, wrist + arm_splay @ Vector((0, 0, -.24)), "Forearm." + side)
    bone("Thigh." + side, hip, knee, "Hips")
    bone("Shin." + side, knee, ankle, "Thigh." + side)
    bone("Foot." + side, ankle, ball, "Shin." + side)
    bone("Toe." + side, ball, ball + Vector((0, .18, -.03)), "Foot." + side)
bpy.ops.object.mode_set(mode="OBJECT")

mesh = bpy.data.meshes.new("North Quay runner surface")
mesh.from_pydata(vertices, [], faces)
mesh.update()
for material in materials:
    mesh.materials.append(material)
for poly, index, use_smooth in zip(mesh.polygons, slots, smooth):
    poly.material_index = index
    poly.use_smooth = use_smooth
avatar = bpy.data.objects.new("Courier | Weighted Character", mesh)
character.objects.link(avatar)
avatar.parent = rig
modifier = avatar.modifiers.new("Runner skin", "ARMATURE")
modifier.object = rig
for data_bone in armature.bones:
    if data_bone.use_deform:
        avatar.vertex_groups.new(name=data_bone.name)
for index, weights in enumerate(skin):
    for name, value in weights.items():
        avatar.vertex_groups[name].add([index], value, "REPLACE")

rest = {joint.name: joint.bone.matrix_local.copy() for joint in rig.pose.bones}
tree = {joint.name: joint.parent and joint.parent.name for joint in rig.pose.bones}
posed = {}
previous_quats = {}
for joint in rig.pose.bones:
    joint.rotation_mode = "QUATERNION"


def rotation(pitch=0, roll=0, yaw=0):
    return Quaternion((0, 0, 1), yaw) @ Quaternion((0, 1, 0), roll) @ Quaternion((1, 0, 0), pitch)


def base_matrix(name):
    parent = tree[name]
    return posed[parent] @ rest[parent].inverted() @ rest[name] if parent else rest[name]


def pose(name, angle=None, absolute=None, shift=None):
    base = base_matrix(name)
    original = rest[name].to_quaternion()
    if absolute is not None:
        local = base.to_quaternion().inverted() @ absolute @ original
    else:
        local = original.inverted() @ angle @ original
    local.normalize()
    if name in previous_quats:
        local.make_compatible(previous_quats[name])
    previous_quats[name] = local.copy()
    joint = rig.pose.bones[name]
    joint.rotation_quaternion = local
    joint.location = base.to_quaternion().inverted() @ shift if shift is not None else (0, 0, 0)
    posed[name] = base @ Matrix.Translation(joint.location) @ local.to_matrix().to_4x4()


def leg(side, target, pitch, toe):
    thigh, shin, foot, toes = (f"{part}.{side}" for part in ("Thigh", "Shin", "Foot", "Toe"))
    hip = base_matrix(thigh).translation
    delta = Vector(target) - hip
    reach = min(THIGH + SHIN - .005, delta.length)
    heading = delta.normalized()
    forward = Vector((0, 1, 0))
    knee_pole = (forward - heading * heading.dot(forward)).normalized()
    along = (THIGH * THIGH - SHIN * SHIN + reach * reach) / (2 * reach)
    knee = heading * along + knee_pole * sqrt(max(0., THIGH * THIGH - along * along))
    pose(thigh, absolute=Vector((0, 0, -1)).rotation_difference(knee.normalized()))
    pose(shin, absolute=Vector((0, 0, -1)).rotation_difference((heading * reach - knee).normalized()))
    pose(foot, absolute=rotation(pitch=-pitch))
    pose(toes, rotation(pitch=-toe))


def blend(a, b, t):
    return tuple(left + (right - left) * t for left, right in zip(a, b))


def interpolate(table, t):
    for (start, a), (end, b) in zip(table, table[1:]):
        if t <= end:
            return blend(a, b, smoothstep(start, end, t))
    return table[-1][1]


def foot_path(phase):
    # Contact sweeps backwards at constant speed. Swing leaves and meets that
    # sweep at the same velocity, so the shoe never stalls at the join.
    stance = .47
    front, back = .68, -.94
    plant_speed = (back - front) / stance
    if phase < stance:
        y = front + plant_speed * phase
        z, pitch, toe = interpolate(((0, (.040, -.20, 0)), (.10, (.006, 0, 0)),
                                     (.28, (.010, .025, 0)), (stance, (.29, .68, -.42))), phase)
    else:
        t = (phase - stance) / (1 - stance)
        tangent = plant_speed * (1 - stance)
        smooth = t * t * (3 - 2 * t)
        y = back + (front - back) * smooth + tangent * t * (1 - t) * (1 - 2 * t)
        z, pitch, toe = interpolate((
            (stance, (.29, .68, -.42)), (.60, (.72, .95, -.13)),
            (.74, (.77, .60, 0)), (.89, (.37, .18, 0)),
            (1, (.040, -.20, 0))), phase)
    return y, z, pitch, toe


# Authored jump and landing poses are in the gameplay root's space. The engine
# supplies the world-space jump arc. The clips only articulate the body.
JUMP = (
    (0, (-.07, .14, .44, .08, .11, -.31, .06, .23, -.24, .20)),
    (.18, (.045, .12, .43, .37, .25, -.59, .54, .65, -.59, .25)),
    (.48, (-.065, .18, .67, .70, .31, -.31, .50, .64, -.45, .05)),
    (.68, (-.08, .17, .62, .63, .22, -.26, .45, .34, -.22, .04)),
    (1, (-.03, .15, .55, .13, -.09, -.38, .20, -.02, .38, .12)),
)
LAND = (
    (0, (-.034, .16, .55, .13, -.09, -.38, .20, -.02, .38, .12)),
    (.32, (-.37, .38, .50, .015, .01, -.43, .04, .42, -.14, .04)),
    (.65, (-.21, .24, .01, .08, .05, -.68, .10, .25, -.36, .05)),
    (1, (-.105, .13, -.45, .23, .34, .57, .02, -.38, .46, .07)),
)


def action_pose(name, t):
    twist = cos(2 * pi * t)
    cycle = sin(2 * pi * t)
    targets = []
    arm = []
    if name in ("Run", "Sprint", "Crouch"):
        # Keep heel strike and toe-off at the same normalized time in all gaits.
        if name == "Crouch":
            drop, lean = -.75 + .027 * sin(4 * pi * t), .63 + .030 * sin(4 * pi * t)
            stride, recovery, drive = .61, .44, .37
            yaw, roll, sway = .094 * twist, .036 * cycle, .044 * cycle
        elif name == "Sprint":
            drop, lean = -.12 - .034 * sin(4 * pi * t + .7), .228 + .022 * sin(4 * pi * t)
            stride, recovery, drive = 1.16, 1.15, .81
            yaw, roll, sway = .158 * twist, .038 * cycle, .046 * cycle
        else:
            drop, lean = -.148 - .041 * sin(4 * pi * t + .7), .151 + .020 * sin(4 * pi * t)
            stride, recovery, drive = 1., 1., .63
            yaw, roll, sway = .12 * twist, .047 * cycle, .052 * cycle
        for offset in (0, .5):
            phase = (t + offset) % 1
            y, lift, pitch, toe = foot_path(phase)
            if name == "Crouch":
                # Compress the airborne recovery while keeping the sole clear
                # of the floor at toe-off, where shoe rotation lowers the toe.
                lift = max(lift * recovery, lift - .39)
                pitch *= .60
                if phase > .35 and phase < .62:
                    lift = max(lift, .30 * abs(pitch))
            else:
                lift += (recovery - 1.) * max(0., lift - .29)
            targets.append((y * stride, lift, pitch, toe))
            swing = -cos(2 * pi * (phase - .045))
            arm.append((drive * swing - .015, .96 + .24 * swing, -.06 * swing))
    elif name == "Idle":
        drop, lean = -.028 + .016 * cycle, .035 + .015 * cycle
        yaw, roll, sway = -.055 + .020 * cycle, .018 * cycle, .028 + .020 * cycle
        targets = [(.15, .002, 0, 0), (-.14, .002, 0, 0)]
        arm = [(.05, .25, -.03), (-.13, .32, .03)]
    else:
        drop, lean, ly, lz, lp, ry, rz, left, right, rp = interpolate(
            JUMP if name == "Jump" else LAND, t)
        yaw, roll, sway = .085, .036, .01
        targets = [(ly, lz, lp, 0), (ry, rz, rp, 0)]
        arm = [(left, 1.06, -.06), (right, .94, .08)]

    pose("Root", rotation())
    pose("Hips", rotation(pitch=-lean * .23, roll=-roll * .55, yaw=yaw),
         shift=Vector((sway, -max(0, -drop - .23) * .57, drop + .098)))
    pose("Spine", rotation(pitch=-lean * .42, roll=roll, yaw=-yaw * .72))
    pose("Chest", rotation(pitch=-lean * .81, roll=roll, yaw=-yaw * .86))
    pose("Neck", rotation(pitch=lean * .34, roll=-roll * .70, yaw=yaw * .29))
    pose("Head", rotation(pitch=lean * .57, roll=-roll * .46, yaw=yaw * .24))
    for (side, sign), (forward, lift, foot_pitch, toe_pitch), (swing, flex, wrist) in zip(
            (("L", 1), ("R", -1)), targets, arm):
        pose("UpperArm." + side, rotation(pitch=swing, roll=-sign * .082, yaw=-sign * .045))
        pose("Forearm." + side, rotation(pitch=flex, roll=sign * .157, yaw=sign * .04))
        pose("Hand." + side, rotation(pitch=wrist, roll=sign * .06))
        leg(side, (sign * .295, forward, .294 + lift), foot_pitch, toe_pitch)


# Use NLA tracks for named independent clips and straight-through glTF export.
rig.animation_data_create()
clips = {"Idle": 144, "Run": 46, "Sprint": 46, "Jump": 41, "Crouch": 46, "Land": 14}
for name, duration in clips.items():
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data.action = action
    previous_quats.clear()
    for time in range(duration + 1):
        action_pose(name, time / duration)
        for joint in rig.pose.bones:
            joint.keyframe_insert("rotation_quaternion", frame=time + 1, group=joint.name)
        rig.pose.bones["Hips"].keyframe_insert("location", frame=time + 1, group="Hips")
    action_slot = rig.animation_data.action_slot
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.action_slot = action_slot
    track.mute = name != "Run"

scene.frame_end = clips["Run"] + 1
scene.frame_set(9)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            viewport = area.spaces.active
            viewport.region_3d.view_distance = 8.5
            viewport.region_3d.view_location = (0, 0, 2.05)
            viewport.region_3d.view_rotation = Quaternion((.45, .40, .52, .60)).normalized()
            viewport.shading.color_type = "MATERIAL"
            viewport.clip_end = 200
rig["Forward axis"] = "+Y"
rig["Action preview"] = "Unmute one NLA track to preview or edit its source action."
rig["Root Motion"] = "World translation is supplied by the game. Foot targets baked in place."
bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/motion-rush-runner.blend"), compress=True)

# The game uses glTF material factors. The editable source retains its fabric nodes.
for material in materials:
    tree = material.node_tree
    shader = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
    for key in ("Base Color", "Roughness", "Normal"):
        for link in list(shader.inputs[key].links):
            tree.links.remove(link)
for track in rig.animation_data.nla_tracks:
    track.mute = False
bpy.ops.export_scene.gltf(
    filepath=str(ROOT / "public/assets/motion-rush-runner.glb"),
    export_format="GLB", export_animation_mode="NLA_TRACKS", export_frame_range=False,
    export_animations=True, export_skins=True, export_normals=True, export_texcoords=False,
    export_optimize_animation_size=True, export_lights=False, export_cameras=False,
)
