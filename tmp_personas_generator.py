import re
import json
import subprocess
import pathlib
p = pathlib.Path('server.js')
txt = p.read_text(encoding='utf-8')
def extract(name):
    m = re.search(rf'const {name}\s*=\s*\[([\s\S]*?)\];', txt)
    assert m, name
    return m.group(1)

personas = extract('personas')
news = extract('newsPersonas')
source = extract('sourceNewsAccounts')

code = f"const process = global.process; const personas = [{personas}]; const newsPersonas = [{news}]; const sourceNewsAccounts = [{source}]; const out = {{personas,newsPersonas,sourceNewsAccounts}}; console.log(JSON.stringify(out));"

tmp = pathlib.Path('tmp_personas_extract.js')
tmp.write_text(code, encoding='utf-8')
result = subprocess.run(['node', str(tmp)], capture_output=True)
stdout = result.stdout.decode('utf-8', errors='replace')
stderr = result.stderr.decode('utf-8', errors='replace')
print('RETURN', result.returncode)
print('STDOUT', stdout[:2000])
print('STDERR', stderr[:2000])
if result.returncode != 0:
    raise SystemExit(stderr)
data = json.loads(stdout)
pathlib.Path('data/default_personas.json').write_text(json.dumps(data, indent=2) + "\n", encoding='utf-8')
tmp.unlink()
print('wrote data/default_personas.json')
