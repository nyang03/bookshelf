#!/usr/bin/env python3
"""노션에서 읽은 기록을 books.js에 반영합니다.

사용법: python3 tools/sync.py 기록.txt
기록.txt는 한 줄에 한 권:
  제목|쪽수|별점(0~5)|인생책(0/1)|시작일|끝일|상태|출판사|시리즈 번호(선택)
날짜는 YYYY-MM-DD, 모르는 값은 비워 둡니다.

이미 있는 책은 달라진 값만 고치고, 새 책은 예스24에서 책등과 크기를 찾아 넣습니다.
기록에 없는 책은 지우지 않습니다. 시리즈 번호를 모르면 '번호 필요'를 출력합니다.
예스24 키는 X-Api-Key 헤더로 보내며, 환경 변수 YES24_KEY가 있으면 사용합니다.
"""
import io, json, os, re, subprocess, sys, urllib.parse
from collections import Counter
from pathlib import Path

JS = Path(__file__).resolve().parent.parent / 'books.js'
NOT_FOUND = 'SEARCH_001'
READ = {'완독', '추천', '재독', '구매한 책', '대여'}  # 읽는중만 빼고 모두 다 읽은 책
# 출판사 이름에 든 말 -> PUB 키
PUBS = {'민음사': 'minumsa', '창비': 'changbi', '위즈덤하우스': 'wisdom', '문학동네': 'munhak', '문학과지성': 'moonji', '현대지성': 'hyundai'}
# 예스24 시리즈 이름 -> (칸 이름, 칸 수 이름)
SERIES = {'민음사 세계문학전집': ('MIN', 'min'), '창비시선': ('CB', 'cb'), '위픽': ('WP', 'wp'),
          '문학동네시인선': ('MD', 'md'), '문학과지성 시인선': ('MJ', 'mj'), '현대지성 클래식': ('HD', 'hd')}


def q(s):
    return json.dumps(s, ensure_ascii=False)


def norm(s):
    return re.sub(r'[\W_]', '', re.sub(r'\(.*?\)|\[.*?\]', '', s.lower()))


def curl(url, *args):
    cmd = ['curl', '-sS', '-L', '-m', '20', *args, url]
    if os.environ.get('YES24_KEY') and url.startswith('https://apis.yes24.com/'):
        cmd[1:1] = ['-H', 'X-Api-Key: ' + os.environ['YES24_KEY']]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode:
        raise RuntimeError(r.stderr.decode()[:200])
    return r.stdout


def find(title, pub):
    """제목이 같은 책 중 출판사가 맞는 것을 먼저, 그다음 많이 팔린 것을 고릅니다."""
    url = 'https://apis.yes24.com/v1/goods/itemList?' + urllib.parse.urlencode(
        {'query': re.sub(r'\(.*?\)', '', title).strip(), 'category': 'BOOK', 'pageSize': 30, 'detail': 'Y'})
    body = curl(url)
    try:
        r = json.loads(body)
    except ValueError:
        raise RuntimeError('예스24 응답을 읽지 못했어요: ' + body.decode(errors='replace')[:200])
    if not r.get('success') and r.get('errorCode') != NOT_FOUND:
        raise RuntimeError(f"예스24: {r.get('errorCode')} {r.get('message')}")
    items = [x for x in (r.get('data') or {}).get('items', []) if norm(x['title']) == norm(title)]
    p = norm(pub)
    match = lambda x: bool(p) and (p in norm(x['publisher']) or norm(x['publisher']) in p)
    return max(items, key=lambda x: (match(x), x.get('salePoint') or 0), default=None)


def spine(item):
    """[상품 번호, 책등 폭(높이 400 기준), 책 높이 mm, 표지 색]"""
    from PIL import Image
    i = item['itemId']
    width, color = 0, '#8b8680'
    try:
        im = Image.open(io.BytesIO(curl(f'https://image.yes24.com/goods/{i}/SIDE/L', '-f')))
        if im.height >= im.width * 2:  # 책등이 없으면 넓적한 안내 그림이 옵니다
            width = round(im.width * 400 / im.height)
    except (RuntimeError, OSError):
        pass
    try:
        im = Image.open(io.BytesIO(curl(f'https://image.yes24.com/goods/{i}/M', '-f'))).convert('RGB')
        px = im.resize((40, 60)).quantize(5).convert('RGB').tobytes()
        top = Counter(tuple(px[k:k + 3]) for k in range(0, 7200, 3)).most_common(5)
        top = [c for c in top if 40 < sum(c[0]) / 3 < 215] or top
        color = '#%02x%02x%02x' % top[0][0]
    except (RuntimeError, OSError):
        pass
    h = item.get('length') or 210
    return [i, width, h if 120 <= h <= 320 else 210, color]


def main(path):
    js = JS.read_text()
    m = re.search(r'const RAW=`\n(.*?)\n`;', js, re.S)
    raw = {l.split('|')[0]: l for l in m[1].split('\n')}
    before = js
    added, changed, need, missing = [], [], [], []

    def edit(name, f):
        nonlocal js
        js, n = re.subn(rf'^const {name}=(.*);$', lambda k: f'const {name}={f(k[1])};', js, count=1, flags=re.M)
        if n != 1:
            raise SystemExit(f'books.js에서 {name}을 찾지 못했어요')

    for line in Path(path).read_text().splitlines():
        if not line.strip():
            continue
        f = [x.strip() for x in line.split('|')]
        if len(f) not in (8, 9):
            raise SystemExit(f'칸 수가 맞지 않아요: {line}')
        t, pages, stars, life, start, end, state, pub = f[:8]
        no = f[8] if len(f) == 9 else ''
        if '`' in t or '${' in t or '\\' in t:
            raise SystemExit(f'제목에 쓸 수 없는 글자가 있어요: {t}')
        for d in (start, end):
            if d and not re.fullmatch(r'\d{4}-\d\d-\d\d', d):
                raise SystemExit(f'날짜 형식이 달라요: {line}')
        if not (start or end):
            missing.append(f'{t}: 날짜 없음, 건너뜀')
            continue
        done = end or (start if state in READ else '')
        date = (done or start)[2:].replace('-', '') + ('' if done else 's')
        new = '|'.join([t, '' if pages == '0' else pages, '' if stars == '0' else stars, life or '0', date])
        if t in raw:
            if raw[t] != new:
                changed.append(f'{raw[t]} -> {new}')
                raw[t] = new
        else:
            raw[t] = new
            added.append(t)
            item = find(t, pub)
            if item:
                js = re.sub(r'(const Y=\{.*?\])\};', lambda k: f'{k[1]},\n{q(t)}:{json.dumps(spine(item), separators=(",", ":"))}}};', js, count=1, flags=re.S)
            else:
                missing.append(f'{t}: 예스24에서 못 찾음')
            for word, key in PUBS.items():
                if word in pub.replace(' ', ''):
                    js, n = re.subn(rf'(\b{key}:\[)', lambda k: k[1] + q(t) + ',', js, count=1)
                    assert n == 1, key
            names = '/'.join(s['seriesName'] for s in (item or {}).get('series') or [])
            for s, (slot, size) in SERIES.items():
                if s not in (names.split('/') if slot == 'WP' else names):  # '위픽 클래식'은 다른 시리즈
                    continue
                if not no:
                    need.append(f'{t}: {s}')
                break
        if no:
            # 번호를 직접 준 책은 출판사 시리즈 칸에 꽂습니다 (예: MD:225)
            slot, _, n = no.partition(':')
            size = {v[0]: v[1] for v in SERIES.values()}.get(slot)
            if not size or not n.isdigit():
                raise SystemExit(f'번호는 MD:225처럼 적어요: {no}')
            if not re.search(rf'^const {slot}=\{{.*?\b{n}"?:', js, re.M):
                edit(slot, lambda v: v[:-1] + f',{n}:{q(t)}}}')
                edit('SIZE', lambda v: re.sub(rf'\b{size}:(\d+)', lambda k: f'{size}:{max(int(k[1]), int(n))}', v))
                changed.append(f'{t}: {slot} {n}번에 꽂음')

    js = js.replace(m[0], 'const RAW=`\n' + '\n'.join(raw.values()) + '\n`;', 1)
    if js != before:
        JS.write_text(js)
    for name, l in (('추가', added), ('변경', changed), ('번호 필요', need), ('확인 필요', missing)):
        for x in l:
            print(f'{name}: {x}')
    if js == before:
        print('변경 없음')


if __name__ == '__main__':
    main(sys.argv[1])
