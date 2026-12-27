"""Only the file and ID primitives needed by the local writer."""
import hashlib, json, re, uuid
from pathlib import Path
SKILL = Path(__file__).resolve().parent

def publish(src, dest):
    src.replace(dest)

def pdf_module():
    try:
        import pymupdf
        return pymupdf
    except ImportError as exc:
        raise ValueError('PyMuPDF missing in this Python; select a Python with pymupdf or install it in an isolated environment.') from exc

def load(path): return json.loads(Path(path).read_text(encoding='utf-8-sig'))

def json_default(obj):
    if isinstance(obj,bytes): return obj.hex()
    if type(obj).__module__.startswith('pymupdf'): return list(obj)
    raise TypeError(f'Unsupported JSON value: {type(obj).__name__}')

def save(path,obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp.' + uuid.uuid4().hex)
    try:
        tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2, default=json_default), encoding='utf-8')
        publish(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)

def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()

def digest(obj): return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def rect_check(page,bbox):
    f=pdf_module(); rect=f.Rect(bbox if bbox else page.rect)
    if rect.is_empty or not page.rect.contains(rect): raise ValueError(f'Invalid/out-of-page region: {bbox}')
    return rect

def valid_id(value):
    if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_.-]*',value): raise ValueError(f'Unsafe/invalid ID: {value}')
    return value
