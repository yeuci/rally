# tooling/clay

Sculpts and lights the models of a Rally game with Python and Blender's `bpy`, without opening Blender. The results are
small enough for a phone. `games/lift`,
`games/declare`, `games/golf`, `games/stairs`, `games/ice`, `games/scarf`, `games/stitch` and `games/yard` are made with it.

This is not a pnpm package, and neither CI nor a game's build needs it: games commit the packed results. You only need
it to change a model.

## Set up

```bash
python3.11 -m venv <venv>                                  # bpy 5.0 needs Python 3.11
<venv>/bin/pip install bpy==5.0.1 pillow black
```

On a bare Linux machine `bpy` also wants a few system libraries (X11, OpenGL); the import error names what is missing.

The characters are sculpted onto the skeleton of KayKit's
[Adventurers](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) by Kay Lousberg (CC0) and use
its clips. Any character file from it works, for example
`addons/kaykit_character_pack_adventures/Characters/gltf/Knight.glb`; `<rig.glb>` below is that file. It is not in this
repository.

## Characters

A character is a function that returns a list of `Part`s, each a shape and its paint (see
`games/lift/scripts/sculpt/people.py`). A shape is a distance field: `ball`, `egg`, `box` and `cone` from `clay.py`, put
together with `mix` (melts them into each other), `cut` and `both`. `figure.py` has the anatomy people share.

```bash
python preview.py <cast.py> <out.png> [names…] [--back] [--coarse 2]    # look at them, a few seconds each
python character.py <cast.py> <name> <rig.glb> <out dir>                # sculpt, thin out, bake, skin: about 40 s
python clips.py <rig.glb> <out.glb> <clip>…                             # the skeleton and its clips, once for all
```

`character.py` writes a skinned mesh of a few thousand triangles and three textures: the colour, a normal map with the
detail of the sculpture, and a mask (red: where a player's colour goes, green: roughness, blue: metal).

The paint is baked from as far away as the light copy strays from the sculpture (`apart` in `transfer.py`), and the log
says which parts needed more than usual. A part that strays far looks angular too: give it more triangles.

## Things

Things without a skeleton are sculpted the same way, but share one texture sheet, so a whole suitcase full of them is one
material (see `games/declare/scripts/sculpt/things.py`).

```bash
python sheet.py <cast.py> <name> <out dir> [--size 2048] [--coarse 2] [--reach 1]   # one mesh each, one sheet
```

Grey spots in the colours mean the light model lies too far from its sculpture for the bake to find it. That happens to
models of very few triangles; `--reach 3.5` looks 3.5 times as far (see `games/golf/scripts/sculpt/build.sh`).

## Rooms

`joinery.py` builds boxes, turned and swept shapes; `surfaces.py` paints tiling pictures and their normal maps; `bake.py`
lights the room with Cycles once and stores the result as a light map and a picture of the room all round for its
reflections. `games/lift/scripts/sculpt/room.py` puts them together; `--look` renders a picture instead of baking.

`games/golf/scripts/sculpt/village.py` does the same out of doors, eight times over: `lightmap` takes a `name` per scene
and a `detail` by object, so the grass you play on gets a finer light map than the houses behind it, and `export` knows
materials whose pictures are shared (`elsewhere`).

`scenery.py` puts copies of a sheet's things into such a scene (`load_sheet`, `place`) and throws away the faces a camera
that only looks one way can never see (`split_unseen`), more than a third of the triangles.

## Files

| File           | What                                                 |
| -------------- | ---------------------------------------------------- |
| `clay.py`      | Distance fields and turning them into a mesh.        |
| `figure.py`    | `Part`, paint and the shared anatomy.                |
| `rig.py`       | Loads the KayKit skeleton without its helper bones.  |
| `character.py` | Sculpture → light, textured, skinned model.          |
| `sheet.py`     | Many sculptures → light models on one texture sheet. |
| `transfer.py`  | What those two share: thinning out, layout, baking.  |
| `clips.py`     | The clips, once for every character.                 |
| `preview.py`   | Renders characters side by side.                     |
| `look.py`      | Scene, clay material, lights and camera for renders. |
| `joinery.py`   | Building a room.                                     |
| `surfaces.py`  | Painted, tiling materials.                           |
| `bake.py`      | Light map, reflections and the export of a room.     |
| `scenery.py`   | A sheet's things in a room; dropping unseen faces.   |

Afterwards a game packs the results with `tooling/model-pipeline` (`compact` stores the numbers in 8 and 16 bits).
Python here is formatted with `black -l 120`.
