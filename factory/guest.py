"""The guest factory: a guest's picture becomes a 3D model that walks.

For every job in factory/jobs/ with "kind": "guest" that has no result yet:
1. free TRELLIS spaces first, then configured credit providers under a shared deadline;
2. the model gets fewer triangles (factory/lighten.mjs geo);
3. it gets bones and moves (factory/rig.py, Blender's Python module) - if that fails it stays a statue;
4. its pictures get lighter (factory/lighten.mjs tex) and it is saved as guests3d/<key>.glb.
A job with "reuse": true skips step 1 when guests3d/<key>.glb already exists.
The result goes to factory/done/<id>.json.
"""
import glob, json, os, re, shutil, subprocess, traceback, sys, struct, tempfile, time, urllib.error

SPACES = ['trellis-community/TRELLIS', 'microsoft/TRELLIS.2', 'JeffreyXiang/TRELLIS']
BLENDER_PY = os.environ.get('BLENDER_PY', 'python3.11')
# Simplify the unrigged mesh only. The final pass keeps skinning and clips intact.
MAX_TRIS, TEX = '45000', '1024'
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
               slat_guidance_strength=3.0, slat_sampling_steps=12, multiimage_algo='stochastic', mesh_simplify=0.9, texture_size=2048)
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


def tripo(picture):
    """Tripo's own API (openapi.tripo3d.com/v3): upload, image-to-model, wait, download."""
    import time, urllib.error, urllib.request, uuid
    key = os.environ.get('TRIPO_KEY')
    if not key:
        raise RuntimeError('no TRIPO_KEY secret')
    base, auth = 'https://openapi.tripo3d.com/v3', {'Authorization': 'Bearer ' + key}
    def call(path, body=None, raw=None, ctype='application/json'):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(base + path, data=data, headers={**auth, **({'Content-Type': ctype} if data else {})}, method='POST' if data else 'GET')
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.load(r)
    b = '----algeria' + uuid.uuid4().hex
    with open(picture, 'rb') as f:
        pic = f.read()
    ext = os.path.splitext(picture)[1].lstrip('.').lower() or 'png'
    form = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="guest.{ext}"\r\nContent-Type: image/{ext}\r\n\r\n').encode() + pic + f'\r\n--{b}--\r\n'.encode()
    token = call('/files', raw=form, ctype='multipart/form-data; boundary=' + b)['data']['file_token']
    try:
        task = call('/generation/image-to-model', {'input': token, 'face_limit': 100000})['data']['task_id']
    except urllib.error.HTTPError as e:
        if e.code != 400:
            raise
        task = call('/generation/image-to-model', {'input': token})['data']['task_id']   # without the detail limit
    global accepted
    accepted = True
    for _ in range(400):   # up to 20 minutes, slower than once a second as Tripo asks
        time.sleep(3)
        d = call(f'/tasks/{task}')['data']
        if d.get('status') == 'success':
            out = d.get('output') or {}
            url = out.get('model_url') or out.get('pbr_model') or out.get('model')
            if not url:
                raise RuntimeError('finished without a model')
            urllib.request.urlretrieve(url, 'tripo.glb')
            return 'tripo.glb'
        if d.get('status') in ('failed', 'cancelled', 'banned', 'expired'):
            raise RuntimeError('Tripo: ' + str(d.get('status')))
    raise RuntimeError('Tripo took too long')


def ai3d(picture):
    """3D AI Studio: Tripo first (closest to Meshy), then TRELLIS.2. Paid only with the account's credits."""
    import base64, io, time, urllib.error, urllib.request
    from PIL import Image
    key = os.environ.get('AI3D_KEY')
    if not key:
        raise RuntimeError('no AI3D_KEY secret')
    im = Image.open(picture).convert('RGBA')
    im.thumbnail((2048, 2048))
    buf = io.BytesIO(); im.save(buf, 'PNG')
    data = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
    def call(path, body=None):
        req = urllib.request.Request('https://api.3daistudio.com' + path, data=json.dumps(body).encode() if body else None,
                                     headers={'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'}, method='POST' if body else 'GET')
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    errors = []
    for path, body in [('/v1/3d-models/tripo/image-to-3d/', {'image': data, 'texture': True}),
                       ('/v1/3d-models/trellis2/generate/', {'image': data, 'resolution': '1024', 'textures': True})]:
        try:
            try:
                task = call(path, body)['task_id']
            except urllib.error.HTTPError as e:
                if e.code != 400:
                    raise
                task = call(path, {**{k: v for k, v in body.items() if k != 'image'}, 'image_url': data})['task_id']   # the other spelling
            global accepted
            accepted = True
            for _ in range(240):   # up to 20 minutes
                time.sleep(5)
                st = call(f'/v1/generation-request/{task}/status/')
                if st.get('status') == 'FINISHED':
                    for r in st.get('results') or []:
                        url = r.get('asset') or r.get('asset_url')
                        if url and (r.get('asset_type') in (None, '3D_MODEL') or '.glb' in url):
                            urllib.request.urlretrieve(url, 'ai3d.glb')
                            return 'ai3d.glb'
                    raise RuntimeError('finished without a model')
                if st.get('status') == 'FAILED':
                    raise RuntimeError(str(st.get('failure_reason'))[:150])
            raise RuntimeError('took too long')
        except Exception as e:
            if accepted or not isinstance(e, urllib.error.HTTPError) or e.code not in (400, 404, 422):
                raise
            errors.append('unsupported request')
    raise RuntimeError(' | '.join(errors))


def node(*args):
    subprocess.run(['node', 'factory/lighten.mjs', *args], check=True, timeout=120)


accepted = False


# Isolate blocking Gradio calls (including their background threads). Only
# sanitized outcomes go into the public job record, never SDK error messages.
PAID = {'tripo': 'TRIPO_KEY', '3daistudio': 'AI3D_KEY'}
REASONS = ('auth', 'quota', 'timeout', 'invalid', 'unavailable', 'failed', 'accepted')


def validate_model(path):
    with open(path, 'rb') as f:
        magic, version, size, length, chunk = struct.unpack('<4sIIII', f.read(20))
        if (magic != b'glTF' or version != 2 or size != os.path.getsize(path)
                or chunk != 0x4E4F534A or not 0 < length < size - 20):
            raise ValueError('bad GLB')
        doc = json.loads(f.read(length))
    if not any('POSITION' in p.get('attributes', {}) for mesh in doc.get('meshes', [])
               for p in mesh.get('primitives', [])):
        raise ValueError('no geometry')
    if any(not entry['uri'].startswith('data:') for kind in ('buffers', 'images')
           for entry in doc.get(kind, []) if 'uri' in entry):
        raise ValueError('external resource')


def classify(exc):
    code = getattr(exc, 'code', None)
    if code in (401, 403):
        return 'auth'
    if code in (402, 429) or QUOTA.search(str(exc)):
        return 'quota'
    if isinstance(exc, TimeoutError):
        return 'timeout'
    if code or isinstance(exc, ConnectionError):
        return 'unavailable'
    return 'failed'


def worker(provider, src, dest):
    try:
        path = tripo(src) if provider == 'tripo' else ai3d(src) if provider == '3daistudio' else trellis(provider, src)
    except Exception as exc:
        return 10 + REASONS.index('accepted' if accepted else classify(exc))
    try:
        shutil.copyfile(path, dest)
        validate_model(dest)
    except Exception:
        return 10 + REASONS.index('invalid')
    return 0


def attempt(provider, src, dest, seconds):
    env = os.environ.copy()
    keep = PAID.get(provider, 'HF_TOKEN')
    for key in (*PAID.values(), 'HF_TOKEN'):
        if key != keep:
            env.pop(key, None)
    try:
        result = subprocess.run([sys.executable, os.path.abspath(__file__), '--provider', provider, src, dest],
                                env=env, timeout=seconds, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return 'timeout'
    code = result.returncode
    if code == 0:
        return 'ok'
    return REASONS[code - 10] if 10 <= code < 10 + len(REASONS) else 'failed'


def generate(src, item, static, deadline, *, free_only=False):
    history = item['attempts'] = []
    with tempfile.TemporaryDirectory(dir='.') as folder:
        raw = os.path.join(folder, 'raw.glb')
        for provider in (SPACES if free_only else [*SPACES, *PAID]):
            event = {'provider': provider}
            history.append(event)
            if provider in PAID and not os.getenv(PAID[provider]):
                event['status'] = 'missing'
                continue
            remaining = int(deadline - time.monotonic())
            if remaining < 30:
                event['status'] = 'timeout'
                break
            print('trying', provider, flush=True)
            reason = attempt(provider, src, raw, min(remaining, 240 if provider in PAID else 150))
            if reason == 'ok':
                dest = 'object.glb' if static else 'statue.glb'
                args = ('12000', 'all', '1024') if static else (MAX_TRIS, 'geo')
                try:
                    node(raw, dest, *args)
                    validate_model(dest)
                except (ValueError, struct.error, subprocess.CalledProcessError):
                    reason = 'invalid'
                else:
                    item['space'] = provider
                    event['status'] = 'ok'
                    return True
            event['status'] = reason
            print(provider, reason, flush=True)
            # Do not submit a second potentially billable request if the first
            # one might already have been accepted.
            if provider in PAID and reason not in ('auth', 'quota'):
                break
    item['quota'] = any(e['status'] == 'quota' for e in history)
    item['error'] = 'no usable model'
    return False


def main():
    deadline = time.monotonic() + 960
    os.makedirs('guests3d', exist_ok=True)
    os.makedirs('factory/done', exist_ok=True)
    for p in sorted(glob.glob('factory/jobs/*.json')):
        if os.path.exists('factory/done/' + os.path.basename(p)):
            continue
        job = json.load(open(p, encoding='utf-8'))
        if job.get('kind') != 'guest':
            continue
        object_job = job.get('staticObject') is True
        res = {'id': job.get('id'), 'ok': True, 'items': []}
        for index, it in enumerate(job.get('items', [])):
            accessory = (not object_job and index == 1 and len(job['items']) == 2
                         and job.get('separateAccessory') is True)
            static = object_job or accessory
            key, src = str(it.get('key', '')), str(it.get('src', ''))
            item = {'key': key, 'ok': False}
            try:
                if not re.fullmatch(r'[\w.-]{1,80}', key) or '..' in src or src.startswith('/') or not os.path.isfile(src):
                    raise ValueError('picture not found: ' + src)
                if accessory and not res['items'][0].get('rigged'):
                    item['error'] = 'No animated character to attach to'
                    raise StopIteration
                # Separate cache keys prevent an object from replacing a walking guest.
                if static != key.startswith('obj-'):
                    raise ValueError('wrong model namespace')
                final = f'guests3d/{key}.glb'
                if job.get('reuse') and os.path.isfile(final):
                    if static:
                        item.update(ok=True, rigged=False, reused=True)
                        res['items'].append(item)
                        continue
                    shutil.copy(final, 'statue.glb')
                    print('reusing', final, flush=True)
                else:
                    if not generate(src, item, static, deadline, free_only=accessory):
                        raise StopIteration
                    if static:
                        os.replace('object.glb', final)
                        item.update(ok=True, rigged=False)
                        res['items'].append(item)
                        continue
                try:   # bones and moves; a statue is still better than nothing
                    subprocess.run([BLENDER_PY, 'factory/rig.py', 'statue.glb', 'rigged.glb'], check=True, timeout=900)
                    node('rigged.glb', final, MAX_TRIS, 'tex', TEX)
                    item['rigged'] = True
                except Exception as e:
                    traceback.print_exc()
                    node('statue.glb', final, MAX_TRIS, 'tex', TEX)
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
    if len(sys.argv) == 5 and sys.argv[1] == '--provider':
        sys.exit(worker(*sys.argv[2:]))
    main()

