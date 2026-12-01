"""Model and export the original Motion Rush transit kit with Blender 5.2.

Run: blender --background --factory-startup --python art/build_assets.py
"""
from math import cos, exp, sin, pi
from pathlib import Path
from random import Random

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
assets = {}


def linear(value):
    return value / 12.92 if value < .04045 else ((value + .055) / 1.055) ** 2.4


def material(name, color, roughness=.66, metal=0, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    rgb = tuple(linear(int(color[i:i+2], 16) / 255) for i in (0, 2, 4))
    mat.diffuse_color = (*rgb, 1)
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Emission Color'].default_value = (*rgb, 1)
    shader.inputs['Emission Strength'].default_value = glow
    return mat


iron = material('Graphite powder coat', '293842', .57, .38)
rubber = material('Molded graphite rubber', '272932', .87)
steel = material('Brushed rail steel', '929DA3', .37, .88)
concrete = material('Warm precast concrete', 'C4B49F', .88)
joint = material('Grout and recessed joints', '806E61', .92)
white = material('Porcelain enamel', 'F3E2C3', .5, .15)
blue = material('Petrol enamel', '2A6877', .48, .24)
lightblue = material('Sea-glass enamel', '63969E', .52, .16)
glass = material('Smoked laminated glass', '213C4A', .26, .24)
glint = material('Glazing reflections', '809E9D', .28, .18)
orange = material('Signal vermilion', 'EB623B', .55, .1)
amber = material('Tactile ochre', 'EFAD47', .62, .08)
lamp = material('Warm signal lens', 'FFF0BA', .28, .15, .55)
red = material('Brake lamp', 'F64238', .26, .15, .42)
gold = material('Satin minted gold', 'E8A536', .36, .74, .07)
gold_edge = material('Polished minted rim', 'FFD473', .28, .86, .18)
soil = material('Planter substrate', '504139', .92)
bark = material('Warm gray bark', '655041', .89)
leaf = [material(f'Canopy {i}', color, .86) for i, color in enumerate(
    ['365D52', '538365', '71A16B', '9BB77D'])]
stone = [material(f'Facade mineral {i}', color, .85) for i, color in enumerate(
    ['DCBA96', 'AF8775', 'C5C6AE', 'C78769', 'B5AFAC', '94A8A4'])]
fabric = material('Jacket ripstop', 'BC492D', .84)
fabric_dark = material('Technical indigo textile', '243A51', .92)
skin = material('Terracotta skin', 'B97755', .72)
hair = material('Dark auburn hair', '392D32', .88)
ballast = [material(f'Crushed stone {i}', color, .94) for i, color in enumerate(
    ['6F6257', '85766A', '958374', '584F4C'])]
wood = material('Creosote stained wood', '594350', .94)
rng = Random(26012026)


def begin(name):
    global parent
    parent = bpy.data.objects.new(name, None)
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    collection.objects.link(parent)
    assets[name] = collection


def coords(point):
    x, y, z = point
    return (x, -z, y)


def piece(obj, mat, name):
    collection = assets[parent.name]
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)
    obj.parent = parent
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def box(point, size, mat, bevel=0, name='Panel', rotation=None):
    w, d, h = (size[0]/2, size[2]/2, size[1]/2)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(
        [(-w,-d,-h),(w,-d,-h),(w,d,-h),(-w,d,-h),
         (-w,-d,h),(w,-d,h),(w,d,h),(-w,d,h)],
        [], [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],
    )
    obj = bpy.data.objects.new(name, mesh)
    obj.location = coords(point)
    if bevel and min(size) >= .075:
        mod = obj.modifiers.new('Manufactured edge radius', 'BEVEL')
        mod.width, mod.segments = bevel, 1
        mod = obj.modifiers.new('Face-weighted shading', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
    if rotation is not None:
        obj.rotation_euler = rotation
    return piece(obj, mat, name)


def orb(point, size, mat, detail=2, name='Sculpted volume'):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = coords(point)
    obj.scale = (size[0], size[2], size[1])
    if detail > 1:
        for face in obj.data.polygons:
            face.use_smooth = True
    return piece(obj, mat, name)


def rod(start, end, radius, mat, sides=8, tip=None, name='Tube'):
    a, b = Vector(coords(start)), Vector(coords(end))
    delta = b-a
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=sides,
        radius1=radius, radius2=radius if tip is None else tip, depth=delta.length)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (a+b)/2
    obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
    return piece(obj, mat, name)


def polygon(points, depth, mat, name):
    """Extrude a filled profile along its normal, in Three.js coordinates."""
    a, b, c = map(Vector, points[:3])
    normal = (b-a).cross(c-a).normalized() * depth
    n = len(points)
    verts = [coords(p) for p in points] + [coords(Vector(p)+normal) for p in points]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    faces += [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    if depth < 0:
        faces = [face[::-1] for face in faces]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    return piece(obj, mat, name)


def insignia(x, y, z, s, mat):
    points = [(-.45,-.75),(.06,-.12),(-.28,-.12),(.42,.75),(.21,.08),(.52,.08)]
    polygon([(x+u*s, y+v*s, z) for u,v in points], .012, mat, 'Cast lightning crest')


# Rolling stock. Wagons use independent profiles for front, middle and rear.
for theme, accent in enumerate([blue, orange, lightblue, amber]):
    for role in ('front', 'middle', 'rear'):
        for route, crown in [('route', 2.5)]:
            begin(f'train-{theme}-{role}-{route}')
            rounded = theme % 2 == 1
            inset = .31 if rounded else .13
            body_size = (2.38, crown-.48, 6.54)
            box((0, (crown+.4)/2-.04, 0), body_size, white, inset, 'Formed carriage body')
            box((0, crown-.085, 0), (2.27,.17,6.6), iron, .05, 'Walkable roof deck')
            box((0,.48,0), (2.05,.34,6.33), iron, .07, 'Underframe')
            for side in (-1, 1):
                box((side*1.193,.96,0), (.035,.34,6.22), accent, .012, 'Fleet enamel stripe')
                box((side*1.187,.72,0), (.043,.05,6.27), steel, name='Body tread')
                for z in (-2.32, -.3, 1.72):
                    h = (crown-1.0)*.46
                    box((side*1.191,crown-.52-h/2,z), (.046,h,1.02), iron, .018, 'Window gasket')
                    box((side*1.22,crown-.52-h/2,z), (.023,h-.09,.94), glass, .01, 'Recessed glazing')
                    box((side*1.234,crown-.59,z), (.006,.027,.69), glint, name='Glazing kick')
                for z in (-1.30, .71):
                    box((side*1.196,(crown+.9)/2,z), (.04,crown-1.13,.77), iron, .016, 'Sliding door reveal')
                    box((side*1.225,(crown+.9)/2,z), (.034,crown-1.20,.68), accent, .01, 'Sliding door leaves')
                    box((side*1.245,crown-.83,z), (.012,.34,.45), glass, .005, 'Door window')
                for z in (-2.13, 2.13):
                    rod((side*.89,.35,z),(side*1.07,.35,z),.32,rubber,10,name='Wheel')
                    rod((side*1.06,.35,z),(side*1.093,.35,z),.19,steel,8,name='Wheel hub')
            for z in (-2.25, 0, 2.25):
                box((0,crown-.017,z), (1.63,.028,.055), steel, name='Roof grip seam')
            if role in ('front','rear'):
                direction = 1 if role == 'front' else -1
                end = 3.24*direction
                box((0,crown*.62,end), (2.12,crown*.57,.32), accent, .13, 'Cab fascia')
                box((0,crown*.75,end+direction*.17),(1.72,crown*.29,.065), glass, .03,'Wraparound windscreen')
                box((0,crown*.90,end+direction*.17),(.84,.12,.071),iron,.018,'Destination panel')
                for i in range(7):
                    box(((i-3)*.10,crown*.9,end+direction*.212),(.067,.038,.012),lamp,name='Destination pixels')
                for x in (-.79,.79):
                    box((x,.99,end+direction*.17),(.45,.19,.085),iron,.025,'Lamp housing')
                    box((x,.99,end+direction*.218),(.36,.09,.015),lamp if direction==1 else red,.006,'Light bar')
                box((0,.39,end), (2.18,.24,.46), rubber,.07,'Anti-climber bumper')
                for x in (-.6,-.4,-.2,0,.2,.4,.6):
                    box((x,.40,end+direction*.23),(.07,.08,.016),steel,name='Bumper ribs')
for name, h in [('route', 2.5),('traffic', 3.0)]:
    begin(f'coupler-{name}')
    for z in (-.13,0,.13):
        box((0,h/2,z), (1.83,h-.42,.09),rubber,.035,'Accordion bellows')
    box((0,h-.05,0), (2.21,.1,.38),iron,.024,'Roof crossover plate')

for direction, name in [(1,'up'),(-1,'down')]:
    begin(f'ramp-{name}')
    length, height = 4.25, 2.5
    def level(z):
        return height*(.5-direction*z/length)
    for x,width,mat in [(0,2.52,iron),(-1.16,.22,amber),(1.16,.22,amber)]:
        raise_by = -.014 if x == 0 else .024
        polygon([(x-width/2, level(-length/2)+raise_by,-length/2),
                 (x+width/2, level(-length/2)+raise_by,-length/2),
                 (x+width/2, level(length/2)+raise_by,length/2),
                 (x-width/2, level(length/2)+raise_by,length/2)],
                .13,mat,'Pressed ramp deck')
    for x in (-1.12,1.12):
        st = (x,.05,direction*(length/2-.2))
        en = (x,height-.12,-direction*(length/2-.2))
        rod(st,en,.083,steel,6,name='Deck edge channel')
        for z in (-1.7,-.55,.55,1.7):
            h = level(z)-.12
            if h > .15:
                box((x,h/2,z),(.14,h,.18),iron,.022,'Rivet post')
                box((x,.06,z),(.34,.11,.44),concrete,.025,'Footplate')
    for i in range(13):
        z = (i-6)*.28
        for sign in (-1,1):
            start = (0,level(z)+.017,z-.10*direction)
            end = (sign*.77,level(z+.11*direction)+.017,z+.11*direction)
            rod(start,end,.03,white if i%4==0 else steel,4,name='Embossed grip chevron')

for name, center, h, width, foot in [('jump',.88,.82,2.72,.50),('slide',2.30,1.02,2.76,.52)]:
    begin(f'barrier-{name}')
    for x in (-1.21,1.21):
        box((x,.125,0),(foot,.16,1.18),iron,.043,'Rubber-isolated foot')
        box((x,center/2+.065,0),(.21,center-.13,.31),iron,.03,'Anodized support')
        for z in (-.43,.43):
            rod((x,.205,z),(x,.228,z),.052,steel,6,name='Anchor bolt')
    box((0,center,0),(width,h,.42),iron,.07,'Extruded frame')
    for z in (-.23,.23):
        box((0,center,z),(width-.13,h-.12,.063),white,.023,'Ceramic warning plate')
        for i in range(4):
            x = (i-1.5)*.49
            y0, y1 = center-h/2+.09, center+h/2-.09
            points = [(x-.15,y0,z*1.17),(x+.09,y0,z*1.17),
                      (x+.34,y1,z*1.17),(x+.10,y1,z*1.17)]
            polygon(points if z>0 else list(reversed(points)),.014,orange,'Baked enamel diagonal')
        for x in (-width/2+.16,width/2-.16):
            box((x,center+h*.29,z*1.24),(.16,.10,.045),lamp,.018,'Amber retroreflector')

begin('coin')
for depth, radius, mat in [(.084,.31,gold),(.107,.285,gold_edge)]:
    rod((0,0,-depth/2),(0,0,depth/2),radius,mat,20,name='Minted token')
for z in (-.059,.059):
    rod((0,0,z-.003),(0,0,z+.003),.243,gold,20,name='Recessed seal')
    insignia(0,0,z*1.12,.249,gold_edge)
for i in range(20):
    angle = i*pi/10
    rod((.30*cos(angle),.30*sin(angle),-.03),(.30*cos(angle),.30*sin(angle),.03),
        .011,gold_edge,4,name='Reeded edge')

# Industrial station furniture and landscape.
begin('lamp-post')
rod((0,.12,0),(0,4.0,0),.105,iron,10,tip=.055,name='Tapered lamp standard')
box((0,.13,0),(.44,.26,.44),concrete,.055,'Cast base')
rod((0,3.98,0),(-.69,4.21,0),.055,iron,8)
box((-.69,4.17,0),(.54,.18,.27),blue,.065,'Die-cast luminaire')
box((-.69,4.073,0),(.40,.025,.17),lamp,.01,'Prismatic diffuser')

begin('railing')
for z in (-3.82,0,3.82):
    box((0,.64,z),(.105,1.28,.13),blue,.02,'Enamel post')
    box((0,.07,z),(.28,.14,.30),iron,.02,'Anchor shoe')
for y in (.49,1.18):
    rod((0,y,-3.96),(0,y,3.96),.061,steel,8,name='Handrail')
for i in range(14):
    box((0,.69,(i-6.5)*.55),(.046,.8,.046),blue,.008,'Infill picket')

begin('planter')
box((0,.22,0),(1.37,.44,1.02),concrete,.075,'Cast planter')
box((0,.455,0),(1.18,.04,.86),soil,.04,'Soil inset')
for x in (-.43,0,.43):
    orb((x,.63,0),(.32,.23,.36),leaf[rng.randrange(1,4)],1,'Ground cover')

for form in range(3):
    for lod in ('near','far'):
        begin(f'tree-{form}-{lod}')
        h = [4.1,5.25,5.0][form]
        rod((0,.03,0),(.12,h*.77,.09),.19,bark,8,tip=.075,name='Tapered branching trunk')
        amount = 9 if lod == 'near' else 4
        for n in range(amount):
            a = n*2.399
            r = (.43+(.49 if n%2 else .21))*[1.05,.76,1.10][form]
            y = h*(.63 + (n/amount)*.29)
            x,z = cos(a)*r,sin(a)*r
            if lod == 'near':
                rod((.08,y*.68,.03),(x,y,z),.061,bark,6,tip=.024,name='Secondary branch')
            orb((x,y,z), (1.10,.83 if form!=1 else 1.01,1.0),
                leaf[(n+form)%len(leaf)],2 if lod=='near' else 1,'Sculpted crown')
for form in range(3):
    begin(f'shrub-{form}')
    for i in range(5):
        a = i*2.4
        orb((.33*cos(a),.28+i*.035,.28*sin(a)),(.45,.38,.43),leaf[(i+form)%4],1,'Layered foliage')
    if form == 2:
        for i in range(6):
            a = i*2.4
            orb((.39*cos(a),.56+i*.018,.3*sin(a)),(.095,.075,.092),amber,1,'Flower cluster')

begin('gantry')
for x in (-8.3,8.3):
    box((x,.24,0),(.94,.48,.93),concrete,.08,'Concrete gantry foundation')
    box((x,6.05,0),(.52,11.65,.58),blue,.06,'Steel upright')
    for side in (-1,1):
        rod((x,9.3,side*.4),(x*.70,11.74,side*.4),.09,steel,6,name='Knee tie')
for z in (-.39,.39):
    for y in (11.03,11.83):
        box((0,y,z),(16.96,.14,.18),iron,.025,'Portal chord')
    for i in range(12):
        x=(i-6)*1.4
        rod((x,11.04,z),(x+1.4,11.81,z),.065,steel,6,name='Truss web')
for x in (-3.15,0,3.15):
    box((x,10.83,0),(.68,.24,.58),iron,.035,'Signal box')
    box((x,10.83,.31),(.49,.12,.028),lamp,.015,'Signal lens')

begin('bridge')
box((0,6.42,0),(18.2,.46,3.1),concrete,.08,'Precast bridge deck')
for x in (-8.5,8.5):
    box((x,3.13,0),(.80,6.23,1.55),concrete,.09,'Rounded abutment pier')
for z in (-1.52,1.52):
    box((0,7.18,z),(18.15,.095,.105),blue,.018,'Bridge coping rail')
    box((0,6.83,z),(18.15,.11,.14),blue,.022,'Bridge bottom rail')
    for i in range(21):
        x=(i-10)*.86
        box((x,7.00,z),(.062,.44,.11),iron,.009,'Parapet rib')
    box((0,6.46,z*1.10),(4.1,.40,.09),blue,.045,'Wayfinding fascia')
    for x in (-.72,0,.72):
        insignia(x,6.46,z*1.14,.155,white)

begin('tunnel')
profile = [(cos(i*pi/16)*6.55,.30+sin(i*pi/16)*6.55,0) for i in range(17)]
for i in range(16):
    x1,y1,_=profile[i]
    x2,y2,_=profile[i+1]
    rod((x1,y1,0),(x2,y2,0),.43,concrete,6,name='Cast arch voussoir')
for x in (-6.55,6.55):
    box((x,.4,0),(.8,.8,1.2),iron,.075,'Tunnel springer')

# Distinct building silhouettes share a dimensional facade grammar.
building_specs = [
    ('broad-block', 6.7, 9.0, 7.6, 4), ('narrow-midrise', 5.4, 12.5, 6.0, 6),
    ('podium-block', 7.4, 11.6, 7.2, 5), ('stepped-block', 6.4, 14.2, 6.8, 6),
    ('compact-tower', 6.3, 18.5, 6.2, 8), ('asymmetric-block', 7.0, 13.4, 7.0, 6),
]
for band in ('near','near-shell','mid','far'):
    for idx, (name,w,h,d,floors) in enumerate(building_specs):
        begin(f'building-{band}-{name}')
        h *= {'near':1,'near-shell':1,'mid':1.32,'far':1.7}[band]
        podium = 2.2 if idx in (0,1) else 3.4
        box((0,podium/2,0),(w,podium,d),stone[idx],.09,'Street-level podium')
        offset = .31 if idx >= 3 else 0
        topw = w*(.76 if idx>=2 else .94)
        topd = d*.88
        if idx == 0:
            topw, topd = w*.97, d*.96
        trim_h = .16 if band=='far' else .082
        box((offset,(h+podium)/2,0),(topw,h-podium,topd),stone[idx],.10,'Upper mass')
        box((offset,podium,0),(w+.11,.16,d+.12),concrete,.025,'Belt course')
        box((offset,h+.06,0),(topw+.19,.14,topd+.18),iron,.035,'Copper coping')
        box((offset+.6,h+.30,-.85),(topw*.53,.42,topd*.46),concrete,.04,'Roof penthouse')
        if idx in (3,4,5):
            box((offset+.32,h+.63,-1.15),(topw*.63,.75,topd*.41),stone[idx],.11,'Setback crown')
        if band=='far':
            for j in (-1,1):
                box((offset+j*topw*.5,h*.65,0),(.09,h*.46,topd*.65),glass,.03,'Distance glazing band')
            continue
        for sign in (-1,1):
            face = offset+sign*topw/2
            for row in range(floors):
                floor = podium+(h-podium)*(row+.52)/floors
                row_h = min(1.33,(h-podium)/floors*.58)
                if band in ('mid','near-shell'):
                    if band == 'near-shell':
                        count = 4 if idx in (0,2,5) else 3
                        for bay in range(count):
                            z = (bay-(count-1)/2)*(topd/(count+.27))
                            box((face+sign*.035,floor,z),(.065,row_h,topd/(count+.27)*.73),glass,name='Glazing')
                    else:
                        box((face+sign*.026,floor,0),(.075,row_h,topd*.82),glass,name='Ribbon glazing')
                    box((face+sign*.072,floor-row_h*.48,0),(.13,trim_h,topd*.86),concrete,name='Window sill')
                    continue
                count = 4 if idx in (0,2,5) else 3
                for bay in range(count):
                    z = (bay-(count-1)/2)*(topd/(count+.27))
                    width=topd/(count+.27)*.73
                    box((face+sign*.018,floor,z),(.066,row_h+.18,width+.08),iron,.019,'Recess frame')
                    box((face+sign*.057,floor,z),(.028,row_h,width),glint if (idx+row+bay)%7 == 0 else glass,.01,'Window inset')
                    box((face+sign*.08,floor-row_h*.25,z),(.045,.044,width),steel,name='Mullion')
                box((face+sign*.074,floor-row_h*.62,0),(.17,.088,topd*.95),concrete,.01,'Deep sill')
            if band=='near':
                wall=sign*w/2
                for z in (-2.0,0,2.0):
                    box((wall+sign*.038,1.08,z),(.068,1.7,1.42),iron,.035,'Arcade frame')
                    box((wall+sign*.081,1.12,z),(.026,1.51,1.24),glass,.025,'Street window')
                box((wall+sign*.39,1.96,0),(.88,.14,2.31),blue,.025,'Folded canopy')
                box((wall+sign*.70,1.88,0),(.065,.033,1.45),lamp,.01,'Arcade wall wash')
                for k in range(7):
                    box((wall+sign*.052,.30+.12*k,0),(.105,.022,d*.97),joint,name='Plinth stone joint')
        if band=='near':
            for side in (-1,1):
                for row in range(max(2,floors-1)):
                    floor=podium+(h-podium)*(row+.55)/floors
                    for x in (-topw*.31,0,topw*.31):
                        box((offset+x,floor,side*(topd/2+.033)),(topw*.195,1.18,.065),glass,.021,'End elevation glazing')
            for n in range(4):
                box((offset+.68,h+.53,-1.35+n*.17),(topw*.44,.054,.06),steel,name='Roof plant fins')

begin('track-bed')
box((0,-.165,0),(11.3,.16,18),ballast[0],.04,'Layered ballast shoulder')
for x in (-3.15,0,3.15):
    box((x,-.095,0),(2.81,.075,18),ballast[1],.022,'Compacted ballast strip')
begin('rail')
section=[(-.17,0),(.17,0),(.17,.022),(.067,.041),(.055,.105),(.109,.112),
         (.1125,.142),(.099,.152),(-.099,.152),(-.1125,.142),(-.109,.112),
         (-.055,.105),(-.067,.041),(-.17,.022)]
polygon([(x,y,9) for x,y in section],-18,steel,'Rolled flat-bottom rail')
begin('sleeper')
box((0,0,0),(3,.13,.43),wood,.035,'Beveled timber sleeper')
for x in (-1.25,1.25):
    box((x,.065,0),(.25,.01,.34),joint,name='End grain plate')
begin('rail-plate')
for z in (-1.5,0,1.5):
    for x in (-.83,.83):
        box((x,.059,z),(.48,.028,.66),iron,.008,'Pressed tie plate')
begin('rail-clip')
for z in (-1.5,0,1.5):
    for x in (-.83,.83):
        for direction in (-1,1):
            a=x+direction*.145
            rod((a,.081,z-.095),(a+direction*.05,.120,z+.065),.035,steel,4,name='Spring clip')
            box((a+direction*.06,.09,z+.062),(.10,.061,.142),iron,.008,'Clip socket')
begin('ballast')
for i in range(24):
    z=(i//8-1)*1.48+rng.uniform(-.42,.42)
    x=(i%8-3.5)*.367+rng.uniform(-.105,.105)
    orb((x,-.056,z),(.16+rng.random()*.06,.051,.15),rng.choice(ballast),1,'Crushed stone')
begin('station-floor')
box((0,-.39,0),(12.1,.38,18),joint,.025,'Station substructure')
for sign in (-1,1):
    for x,width,h,mat in [(6.99,2.08,.64,concrete),(9.39,2.72,.46,concrete),
                          (13.38,5.25,.36,stone[4]),(58,84,.30,stone[5])]:
        box((sign*x,(h-.33)/2,0),(width,h+.33,18),mat,.012,'Station pavement')
    box((sign*6.02,.58,0),(.18,.13,18),white,.012,'Platform nosing')
    box((sign*6.24,.646,0),(.29,.021,18),amber,.009,'Tactile warning edge')
    for z in (-8.94,-5.95,-2.97,0,2.97,5.95,8.94):
        box((sign*7.31,.642,z),(1.39,.012,.035),joint,name='Stone tile joint')
        box((sign*9.39,.463,z),(2.6,.01,.037),joint,name='Sidewalk expansion joint')
    box((sign*8.15,.49,0),(.18,.12,18),joint,.013,'Chamfered curb')

begin('station-tactile')
for sign in (-1,1):
    for j in range(36):
        for x in (6.19,6.29):
            box((sign*x,.660,(j-17.5)*.50),(.055,.021,.20),gold,name='Raised tactile strip')
begin('distant-sleeper')
box((0,0,0),(3,.13,.43),wood,name='Distance timber sleeper')
begin('catenary')
for x in (-3.15,0,3.15):
    rod((x,11.55,-9),(x,11.55,9),.019,iron,4,name='Overhead contact wire')

# Avatar is built in rigid articulated sections aligned to the game's pivots.
begin('avatar-pelvis')
orb((0,.03,0),(.49,.30,.33),fabric_dark,name='Tailored hip')
box((0,.231,0),(.92,.10,.53),rubber,.048,'Webbing waistband')
box((0,.23,-.279),(.21,.10,.045),steel,.02,'Belt buckle')
begin('avatar-torso')
orb((0,.66,0),(.70,.71,.40),fabric,name='Sculpted running shell')
orb((0,1.19,.25),(.40,.27,.25),white,name='Folded performance hood')
box((0,.72,.44),(.64,.67,.23),fabric_dark,.106,'Transit day pack')
box((0,.69,.574),(.51,.43,.052),blue,.062,'Molded pack pocket')
insignia(0,.70,.614,.21,lamp)
for x in (-.36,.36):
    rod((x,1.20,-.27),(x,.23,-.34),.043,rubber,6,name='Shoulder harness')
    box((x,.66,-.392),(.105,.12,.038),steel,.014,'Strap adjuster')
rod((0,.21,-.37),(0,1.20,-.31),.019,white,6,name='Jacket zipper')
begin('avatar-head')
rod((0,-.16,0),(0,.24,0),.18,skin,10,name='Neck')
orb((0,.48,-.012),(.415,.475,.40),skin,3,'Sculpted face')
for x in (-.4,.4):
    orb((x,.44,.012),(.096,.126,.093),skin,2,'Ear')
orb((0,.42,-.408),(.09,.10,.083),skin,2,'Nose')
orb((0,.74,.03),(.44,.275,.397),hair,2,'Swept crop')
for i in range(7):
    x=(i-3)*.10
    orb((x,.80+sin(i*.67)*.055,-.17),(.112,.173,.27),hair,2,'Hair lock')
for x in (-.171,.171):
    orb((x,.55,-.363),(.105,.061,.043),white,2,'Eye')
    orb((x,.551,-.402),(.042,.046,.017),hair,2,'Pupil')
rod((-.1,.292,-.365),(.1,.30,-.365),.018,hair,6,name='Mouth')
begin('avatar-shoulder')
orb((0,-.21,0),(.246,.32,.239),fabric,2,'Jacket sleeve')
orb((0,-.50,0),(.174,.285,.168),fabric_dark,2,'Compression sleeve')
box((0,-.35,.174),(.17,.17,.055),white,.025,'Sleeve patch')
begin('avatar-elbow')
orb((0,-.26,0),(.161,.305,.15),fabric_dark,2,'Forearm')
orb((0,-.62,-.016),(.157,.173,.141),skin,2,'Hand')
orb((.112,-.56,-.075),(.075,.12,.082),skin,2,'Thumb')
box((0,-.49,0),(.30,.105,.27),blue,.035,'Cuff')
begin('avatar-hip')
orb((0,-.36,0),(.237,.46,.231),fabric_dark,2,'Tapered running trousers')
box((0,-.35,.195),(.26,.26,.095),blue,.057,'Cargo pocket')
begin('avatar-knee')
orb((0,-.28,0),(.188,.43,.174),fabric_dark,2,'Lower leg')
orb((0,-.04,-.083),(.177,.19,.15),rubber,2,'Knee reinforcement')
begin('avatar-ankle')
box((0,-.213,-.16),(.51,.145,.83),white,.067,'Molded foam midsole')
orb((0,-.102,-.18),(.237,.186,.421),blue,2,'Technical sneaker upper')
box((0,-.273,-.16),(.47,.055,.77),rubber,.025,'Split traction outsole')
for i in range(4):
    box((0,-.005,-.27-i*.052),(.238,.028,.024),white,.011,'Laces')
box((0,-.12,.224),(.19,.132,.066),orange,.02,'Heel pull tab')

begin('bench')
for x in (-.81,.81):
    box((x,.26,0),(.16,.53,.52),iron,.028,'Cast seat support')
    box((x,.63,.24),(.08,.51,.08),iron,.016,'Backrest strut')
for z in (-.21,-.073,.073,.21):
    box((0,.485,z),(2.14,.095,.113),wood,.03,'Rounded wood seat slat')
for y in (.63,.78,.92):
    box((0,y,.27),(2.14,.11,.08),wood,.025,'Wood backrest slat')

begin('utility')
box((0,.65,0),(.73,1.30,.59),blue,.064,'Signal relay cabinet')
box((0,.75,-.30),(.61,1.06,.051),iron,.025,'Service door')
box((-.20,.65,-.34),(.104,.045,.045),steel,.008,'Quarter-turn latch')
for i in range(7):
    box((0,.92+i*.034,-.335),(.34,.018,.036),steel,.005,'Vent louver')
box((0,.084,0),(.87,.168,.69),concrete,.027,'Precast plinth')
insignia(.14,.46,-.351,.13,amber)

begin('cloud')
orb((0,0,0),(1,.78,.92),white,2,'Atmospheric lobe')
begin('contact-shadow')
rod((0,-.002,0),(0,.002,0),1,rubber,24,name='Contact decal')
begin('landing-ring')
for i in range(24):
    a,b=i*pi/12,(i+1)*pi/12
    polygon([(cos(a)*.55,sin(a)*.55,0),(cos(a)*.76,sin(a)*.76,0),
             (cos(b)*.76,sin(b)*.76,0),(cos(b)*.55,sin(b)*.55,0)],.003,lamp,'Ring segment')
begin('spark')
orb((0,0,0),(.095,.135,.095),gold_edge,1,'Coin shard')

def export_surface_grain():
    size = 128
    tile = Random(26012026)
    fine = [[tile.random() for _ in range(size)] for _ in range(size)]
    large = [[tile.random() for _ in range(16)] for _ in range(16)]

    def sample(x, y):
        i, j = x//8, y//8
        u, v = (x%8)/8, (y%8)/8
        u, v = u*u*(3-2*u), v*v*(3-2*v)
        a = large[j][i]*(1-u) + large[j][(i+1)%16]*u
        b = large[(j+1)%16][i]*(1-u) + large[(j+1)%16][(i+1)%16]*u
        return a*(1-v)+b*v

    pixels = []
    for y in range(size):
        for x in range(size):
            coarse = sample(x,y)
            grain = fine[y][x]
            aggregate = .58 + (coarse-.5)*.32 + (grain-.5)*.44
            brushing = .53 + (fine[y][x//16]-.5)*.27 + (grain-.5)*.22
            textile = .55 + .15*cos(x*pi/2)*cos(y*pi/2) + (grain-.5)*.14
            pixels.extend((aggregate, brushing, textile, 1))
    write_texture('Seamless material grain', 'transit-surface.png', size, size, pixels)


def write_texture(name, filename, width, height, pixels):
    image = bpy.data.images.new(name, width=width, height=height)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels)
    image.filepath_raw = str(ROOT/'public'/'assets'/filename)
    image.file_format = 'PNG'
    image.save()
    image.pack()
    image.use_fake_user = True


def bake_atmosphere():
    width, height = 128, 64
    fog = (0.78, 0.87, 0.88)
    zenith = (0.15, 0.38, 0.60)
    low_sky = (0.40, 0.65, 0.76)
    station = (.23,.27,.25)
    warm = (.99,.81,.56)

    def mix(first, second, amount):
        return tuple(a * (1-amount) + b*amount for a,b in zip(first,second))

    panorama, lighting = [], []
    for y in range(height):
        v = (y+.5)/height
        height_factor = max(0, min(1, (v-.5)*8))
        reflected = mix(station, fog, min(1,v*2)) if v < .5 else mix(fog, zenith, height_factor*.72)
        high = mix(fog, low_sky, height_factor)
        high = mix(high, zenith, max(0,(v-.60)/.4)**.65)
        for x in range(width):
            angle = x/width
            azimuth = abs(angle-.92)
            azimuth = min(azimuth,1-azimuth)
            glow = exp(-(azimuth**2/.013+(v-.61)**2/.015))
            sky = mix(high,warm,glow*.23*height_factor)
            reflected_color = mix(reflected,warm,glow*.48)
            panorama.extend((*[linear(c) for c in sky],1))
            lighting.extend((*[linear(c) for c in reflected_color],1))
    write_texture('Station afternoon panorama', 'transit-sky.png', width, height, panorama)
    write_texture('Station afternoon reflection', 'transit-reflection.png', width, height, lighting)


export_surface_grain()
bake_atmosphere()


def arrange_authoring_view():
    # Keep every named model editable and spatially separated in the .blend file.
    from mathutils import Quaternion
    for index, name in enumerate(sorted(assets)):
        obj = bpy.data.objects[name]
        obj.location = ((index%8-3.5)*19, (index//8)*26, 0)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                viewport = area.spaces.active
                viewport.region_3d.view_distance = 185
                viewport.region_3d.view_location = (0,106,0)
                viewport.region_3d.view_rotation = Quaternion((.84,.49,.11,.21)).normalized()
                viewport.shading.color_type = 'MATERIAL'
                viewport.clip_end = 1500


# Preserve all named editable parts, then export a single model library. The
# browser flattens each asset into a single draw-call geometry with PBR channels.
arrange_authoring_view()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'motion-rush-transit.blend'), compress=True)
for name in assets:
    bpy.data.objects[name].location = (0,0,0)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(
    filepath=str(ROOT/'public'/'assets'/'motion-rush-transit.glb'),
    export_format='GLB', export_apply=True, export_materials='EXPORT',
    export_texcoords=False, export_normals=True, export_cameras=False, export_lights=False,
)
