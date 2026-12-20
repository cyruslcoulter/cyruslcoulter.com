"""Download the Poly Haven (CC0) decor scans used by tools/decor.py into $DECOR_SRC.

    python3 office/tools/fetch_decor.py
"""
import concurrent.futures as cf
import json
import os
import urllib.request

SRC = os.environ.get('DECOR_SRC', '/tmp/decor_src')
UA = {'User-Agent': 'cyruslcoulter.com-office-decor-tool'}
IDS = ['potted_plant_01', 'potted_plant_02', 'potted_plant_04', 'pachira_aquatica_01', 'calathea_orbifolia_01',
       'fern_02', 'ceramic_vase_01', 'ceramic_vase_02', 'ceramic_vase_03', 'ceramic_vase_04', 'Camera_01',
       'lambis_shell', 'standing_picture_frame_01', 'hanging_picture_frame_01', 'wall_clock',
       'mid_century_lounge_chair', 'modern_arm_chair_01', 'modern_wooden_cabinet', 'modern_coffee_table_01',
       'side_table_01', 'gaming_console', 'chess_set', 'cassette_player',
       'carved_wooden_elephant', 'decorative_book_set_01']


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()


def jobs_for(asset):
    files = json.loads(get('https://api.polyhaven.com/files/' + asset))
    # The book set is published as a .blend only (per-book layered cover shaders).
    kind = 'gltf' if 'gltf' in files else 'blend'
    entry = files[kind]['2k'][kind]
    out = [(entry['url'], os.path.join(SRC, asset, os.path.basename(entry['url'])))]
    out += [(v['url'], os.path.join(SRC, asset, p)) for p, v in entry.get('include', {}).items()]
    return out


def fetch(job):
    url, path = job
    if os.path.exists(path) and os.path.getsize(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(get(url))


if __name__ == '__main__':
    jobs = [j for a in IDS for j in jobs_for(a)]
    with cf.ThreadPoolExecutor(12) as ex:
        list(ex.map(fetch, jobs))
    print(len(jobs), 'files in', SRC)
