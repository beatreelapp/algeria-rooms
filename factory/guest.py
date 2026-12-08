"""The guest factory: a guest's picture becomes a 3D model that walks.

For every job in factory/jobs/ with "kind": "guest" that has no result yet:
1. the picture goes to a free TRELLIS space on Hugging Face (MIT licence), which makes a 3D model;
   if one space is down it tries the next one; the free daily GPU time belongs to the HF_TOKEN account;
2. the model gets fewer triangles (factory/lighten.mjs geo);
3. it gets bones and moves (factory/rig.py, Blender's Python module) - if that fails it stays a statue;
4. its pictures get lighter (factory/lighten.mjs tex) and it is saved as guests3d/<key>.glb.
A job with "reuse": true skips step 1 when guests3d/<key>.glb already exists.
The result goes to factory/done/<id>.json.
"""
import glob, json, os, re, shutil, subprocess, traceback

SPACES = ['trellis-community/TRELLIS', 'microsoft/TRELLIS.2', 'JeffreyXiang/TRELLIS']
BLENDER_PY = os.environ.get('BLENDER_PY', 'python3.11')
QUOTA = re.compile(r'quota|exceeded|ZeroGPU|GPU duration|limit', re.I)


def as_path(x):
    """gradio answers with a path, a dict with a path, or a list of them"""
    if isinstance(x, (list, tuple)):
        for y in reversed(x):
            p = as_path(y)
            if p:
                return p
        return None
    if isinstance(x, dict):
        return as_path(x.get('value') or x.get('path') or x.get('name'))
    return x if isinstance(x, str) and os.path.isfile(x) else None


def trellis(space, picture):
    from gradio_client import Client, handle_file
    c = Client(space, hf_token=os.environ.get('HF_TOKEN') or None, verbose=False)
    eps = c.view_api(return_format='dict', print_info=False)['named_endpoints']
    print(space, 'offers', ', '.join(eps), flush=True)
    names = lambda ep: {p.get('parameter_name') for p in eps[ep].get('parameters', [])}
    pick = lambda want, ep: {k: v for k, v in want.items() if k in names(ep)}
    if '/start_session' in eps:
        c.predict(api_name='/start_session')
    img = handle_file(picture)
    if '/preprocess_image' in eps:   # cuts the background away, as the space's own page does
        img = handle_file(as_path(c.predict(image=img, api_name='/preprocess_image')))
    gen = dict(image=img, multiimages=[], is_multiimage=False, seed=0, randomize_seed=False, ss_guidance_strength=7.5, ss_sampling_steps=12,
               slat_guidance_strength=3.0, slat_sampling_steps=12, multiimage_algo='stochastic', mesh_simplify=0.95, texture_size=1024)
    if '/generate_and_extract_glb' in eps:   # one call does it all (trellis-community)
        out = c.predict(**pick(gen, '/generate_and_extract_glb'), api_name='/generate_and_extract_glb')
    elif '/image_to_3d' in eps and '/extract_glb' in eps:   # the original two calls
        c.predict(**pick(gen, '/image_to_3d'), api_name='/image_to_3d')
        out = c.predict(**pick(gen, '/extract_glb'), api_name='/extract_glb')
    else:   # any other call that takes an image and gives a GLB
        ep = next((e for e in eps if 'glb' in e.lower() and 'image' in names(e)), None)
        if not ep:
            raise RuntimeError('this space has no call that makes a GLB from a picture')
        out = c.predict(**pick(gen, ep), api_name=ep)
    glb = as_path(out)
    if not glb or not glb.lower().endswith('.glb'):
        raise RuntimeError('the space gave no GLB file')
    return glb


def node(*args):
    subprocess.run(['node', 'factory/lighten.mjs', *args], check=True)


def main():
    os.makedirs('guests3d', exist_ok=True)
    os.makedirs('factory/done', exist_ok=True)
    for p in sorted(glob.glob('factory/jobs/*.json')):
        if os.path.exists('factory/done/' + os.path.basename(p)):
            continue
        job = json.load(open(p, encoding='utf-8'))
        if job.get('kind') != 'guest':
            continue
        res = {'id': job.get('id'), 'ok': True, 'items': []}
        for it in job.get('items', []):
            key, src = str(it.get('key', '')), str(it.get('src', ''))
            item = {'key': key, 'ok': False}
            try:
                if not re.fullmatch(r'[\w.-]{1,80}', key) or '..' in src or src.startswith('/') or not os.path.isfile(src):
                    raise ValueError('picture not found: ' + src)
                final = f'guests3d/{key}.glb'
                if job.get('reuse') and os.path.isfile(final):
                    shutil.copy(final, 'statue.glb')
                    print('reusing', final, flush=True)
                else:
                    errors = []
                    for space in SPACES:
                        try:
                            print('trying', space, flush=True)
                            shutil.copy(trellis(space, src), 'raw.glb')
                            item['space'] = space
                            break
                        except Exception as e:
                            traceback.print_exc()
                            errors.append(f'{space}: {str(e)[:160]}')
                    if 'space' not in item:
                        item['error'] = ' | '.join(errors)[:600]
                        item['quota'] = any(QUOTA.search(x) for x in errors)
                        raise StopIteration
                    node('raw.glb', 'statue.glb', '10000', 'geo')
                try:   # bones and moves; a statue is still better than nothing
                    subprocess.run([BLENDER_PY, 'factory/rig.py', 'statue.glb', 'rigged.glb'], check=True, timeout=900)
                    node('rigged.glb', final, '10000', 'tex')
                    item['rigged'] = True
                except Exception as e:
                    traceback.print_exc()
                    node('statue.glb', final, '10000', 'tex')
                    item.update(rigged=False, rig_error=str(e)[:200])
                item['ok'] = True
                print('built', final, 'rigged' if item['rigged'] else 'as a statue', flush=True)
            except StopIteration:
                pass
            except Exception as e:
                traceback.print_exc()
                item['error'] = str(e)[:300]
            res['ok'] = res['ok'] and item['ok']
            res['items'].append(item)
        with open('factory/done/' + os.path.basename(p), 'w', encoding='utf-8') as f:
            json.dump(res, f)


if __name__ == '__main__':
    main()
