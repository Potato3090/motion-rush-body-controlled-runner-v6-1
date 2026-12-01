"""Pack Blender's authoring export into the distributable meshopt GLB."""
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
ASSET = ROOT / 'public' / 'assets' / 'motion-rush-transit.glb'


def rewrite_glb(source, target, update):
    content = source.read_bytes()
    magic, version, original_size, json_size, chunk_type = struct.unpack_from('<5I', content)
    doc = json.loads(content[20:20+json_size])
    update(doc)
    desc = json.dumps(doc, separators=(',', ':')).encode()
    desc += b' ' * (-len(desc) % 4)
    binary = content[20+json_size:original_size]
    target.write_bytes(
        struct.pack('<5I', magic, version, 20+len(desc)+len(binary), len(desc), chunk_type)
        + desc + binary
    )


def keep_root_names(doc):
    roots = set(doc['scenes'][doc.get('scene', 0)]['nodes'])
    for index, node in enumerate(doc['nodes']):
        if index not in roots:
            node.pop('name', None)
    for mesh in doc['meshes']:
        mesh.pop('name', None)


if __name__ == '__main__':
    with TemporaryDirectory() as working:
        local = Path(working)
        rewrite_glb(ASSET, local / 'unpacked.glb', keep_root_names)
        subprocess.run(
            ['npm', 'exec', '--yes', '--package=gltfpack@1.3.0', '--', 'gltfpack',
             '-i', str(local / 'unpacked.glb'), '-o', str(local / 'packed.glb'),
             '-kn', '-km', '-ke', '-c', '-vpf', '-vnf'],
            check=True,
        )
        ASSET.write_bytes((local / 'packed.glb').read_bytes())
