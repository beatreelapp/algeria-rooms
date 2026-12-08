"""The guest factory, first part: a guest's picture becomes a 3D model.

For every job in factory/jobs/ with "kind": "guest" that has no result yet, it sends the picture to a free
TRELLIS space on Hugging Face (MIT licence), takes the GLB it makes, lightens it for a phone
(factory/lighten.mjs) and saves it as guests3d/<key>.glb. The result goes to factory/done/<id>.json.
If one space is down it tries the next one. The free daily GPU time belongs to the HF_TOKEN account.
"""
import glob, json, os, re, shutil, subprocess, traceback

SPACES = ['trellis-community/TRELLIS', 'JeffreyXiang/TRELLIS', 'Nymbo/TRELLIS', 'sthamann83/TRELLIS']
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
    if '/image_to_3d' not in eps or '/extract_glb' not in eps:
        raise RuntimeError('this space has no image_to_3d / extract_glb')
    names = lambda ep: {p.get('parameter_name') for p in eps[ep].get('parameters', [])}
    if '/start_session' in eps:
        c.predict(api_name='/start_session')
    img = handle_file(picture)
    if '/preprocess_image' in eps:   # cuts the background away, as the space's own page does
        img = handle_file(as_path(c.predict(image=img, api_name='/preprocess_image')))
    want = dict(image=img, multiimages=[], is_multiimage=False, seed=0, ss_guidance_strength=7.5, ss_sampling_steps=12,
                slat_guidance_strength=3.0, slat_sampling_steps=12, multiimage_algo='stochastic')
    c.predict(**{k: v for k, v in want.items() if k in names('/image_to_3d')}, api_name='/image_to_3d')
    out = c.predict(**{k: v for k, v in dict(mesh_simplify=0.95, texture_size=1024).items() if k in names('/extract_glb')}, api_name='/extract_glb')
    glb = as_path(out)
    if not glb:
        raise RuntimeError('the space gave no GLB file')
    return glb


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
                errors = []
                for space in SPACES:
                    try:
                        print('trying', space, flush=True)
                        raw = trellis(space, src)
                        shutil.copy(raw, 'raw.glb')
                        subprocess.run(['node', 'factory/lighten.mjs', 'raw.glb', f'guests3d/{key}.glb', '10000'], check=True)
                        item.update(ok=True, space=space)
                        print('built', key, 'with', space, flush=True)
                        break
                    except Exception as e:
                        traceback.print_exc()
                        errors.append(f'{space}: {str(e)[:160]}')
                if not item['ok']:
                    item['error'] = ' | '.join(errors)[:600]
                    item['quota'] = any(QUOTA.search(x) for x in errors)
            except Exception as e:
                traceback.print_exc()
                item['error'] = str(e)[:300]
            res['ok'] = res['ok'] and item['ok']
            res['items'].append(item)
        with open('factory/done/' + os.path.basename(p), 'w', encoding='utf-8') as f:
            json.dump(res, f)


if __name__ == '__main__':
    main()
