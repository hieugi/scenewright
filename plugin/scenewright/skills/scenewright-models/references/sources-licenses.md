# Source (A): finding models, reading licenses, candidate table, credits

Read this when: you look for free models: sources, reading licences, the candidate table, CREDITS.

For source (A): Claude searches, checks licenses and proposes; the user approves before anything is downloaded. Models the
user brings (source B) skip this file — see `intake.md`.

Contents
1. Sources to search first
2. Reading licenses
3. Candidate table and the approval stop
4. Downloading
5. CREDITS.md
6. Models and git

---

## 1. Sources to search first

| Source | License | Strong at | Automated download | Notes |
|---|---|---|---|---|
| **Poly Haven** (polyhaven.com/models) | CC0 | Real scans: food, household items, furniture, plants, rocks; a `rigged` category | Yes, API | glTF at 1k/2k/4k/8k — pick the size at download |
| **Smithsonian Open Access 3D** (3d.si.edu) | Mostly CC0, check each | Artifacts, fossils, animals | Varies | Very dense meshes |
| **Quaternius** (quaternius.com) | CC0 | Animated low-poly animals, characters, trees | Zip packs | Stylized |
| **Kenney** (kenney.nl) | CC0 | Low-poly game props, vehicles, cities | Zip packs | Stylized |
| **Khronos glTF-Sample-Assets** (GitHub) | Per model | Loader, PBR and extension tests | Yes | Rarely scene content |
| **Sketchfab** ("Downloadable" + CC filter) | Mixed, read each | Largest library: food, characters, animals, products | **No** (login) | Claude reads page and license; the user downloads |

Order: Poly Haven → Smithsonian → Sketchfab (real, mixed licenses) → Quaternius/Kenney for stylized scenes.

**Poly Haven API** (send a generic User-Agent, no personal details):
- `GET https://api.polyhaven.com/assets?type=models&categories=food` → models in a category.
- `GET https://api.polyhaven.com/info/<id>` → `name`, `authors`, `polycount`, `dimensions` (real size in mm — use it as
  `--real-size`), `categories`.
- `GET https://api.polyhaven.com/files/<id>` → `gltf.<1k|2k|4k|8k>.gltf` with the `.gltf` `url` and `include` (relative path
  → `url` of `.bin` and textures); download every `include` entry to its relative path.

**Avoid** pages without a license, models ripped from games or films, reuploads. Paid models (TurboSquid, CGTrader,
Sketchfab Store) are bought by the user: source (B).

## 2. Reading licenses

| License | Use in a scene? | Modify (decimate, resize)? | Obligations |
|---|---|---|---|
| CC0 / Public Domain | Yes, commercial too | Yes | None (credit anyway, for traceability) |
| CC-BY 4.0 | Yes, commercial too | Yes | Author, model name, link, license link, **and what was changed** |
| CC-BY-SA | Yes | Yes | As CC-BY; the **modified model** is released under SA |
| CC-BY-NC | Non-commercial only | Yes | As CC-BY; ask the user's purpose first |
| CC-BY-ND | Unmodified only | **No** — optimizing is modifying | Avoid: optimization is nearly always needed |
| Store licenses (Sketchfab Standard / Editorial) | Per terms | Per terms | Source (B): the user buys and is responsible |
| None stated | **Don't propose** | — | — |

Record the license **at download time** (authors can change it): copy its name and the page link into CREDITS right away.

## 3. Candidate table and the approval stop

2–3 candidates per object, side by side:

| Object | # | Model (page link) | Author | License | Triangles | Textures | Format | Rig / animation | Notes |
|---|---|---|---|---|---|---|---|---|---|
| onion | 1 | Yellow Onion — polyhaven.com/a/yellow_onion | Kuutti Siitonen | CC0 | 5.4k (page polycount) | 1k–8k | glTF | no | real scan, light, real size 7×7×9 cm given |

- Numbers come from the source page; unknowns are "?" and get measured after download — don't guess.
- Notes: realism up close, style fit, weight against the budget. Say whether you saw a preview ("preview not seen").
- End with the choice question and **download nothing before the user answers**. "Skip, draw it in code" is a valid choice.

## 4. Downloading

- Into `models/src/<name>/`, keeping file names and subfolders (glTF references files by relative path).
- Pick texture size at download when offered: 2k for a hero seen close, 1k for props — cheaper than shrinking 8K.
- Extract archives into a new folder; run nothing inside.
- Then `node glb-inspect.mjs <file> --real-size <m>` (`budget-optimize.md`).

## 5. CREDITS.md

Next to `index.html`, shipped with the page:

```markdown
# Model credits

| Model | File in page | Source | Author | License | Changes |
|---|---|---|---|---|---|
| Yellow Onion | models/onion.glb | https://polyhaven.com/a/yellow_onion | Kuutti Siitonen | CC0 | decimated 50%, texture 2k → 1k WebP, meshopt |
| Pizza (scan) | models/pizza.glb | provided by the user (pizza-scan.usdz) | — | — | USDZ → GLB, ground cut, decimated |
| Espresso machine | models/espresso.glb | built in Blender from the user's photos (`build_espresso.py`) | — | — | — |

Everything else in the scene (room, lights, table, materials, sound) is generated in code.
```

CC-BY also needs a visible credit line (screen corner, "About" panel), not only the file.

## 6. Models and git

- `.gitignore` `models/src/` (heavy, re-downloadable from CREDITS links).
- Optimized models may be committed when the license allows redistribution (CC0, CC-BY with CREDITS) and the repo accepts
  a few MB of binaries; above about 20 MB consider Git LFS or keep them out.
- Source (B) models: the user decides; for a public repo mention it once, in one line.
