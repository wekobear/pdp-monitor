"""Create a separate source tree without a Git remote, sample history or original images."""
import argparse
import json
import re
from pathlib import Path
from shutil import copyfile

source = Path(__file__).resolve().parents[1]
cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument('destination', type=Path)
cli.add_argument('--repo', required=True, metavar='OWNER/NAME')
args = cli.parse_args()
target = args.destination.expanduser().resolve()
if target.exists() or source in target.parents:
    cli.error('请选择当前项目以外、尚不存在的目录')
if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9_.-]*',args.repo):
    cli.error('请用 owner/name 指定你自己的仓库')
cfg = json.loads((source/'config/schedule.json').read_text(encoding='utf-8'))
cfg.update(repo=args.repo, campaigns=[])
target.mkdir(parents=True)
for pattern in ('.gitignore','.gitattributes','README.md','AI_START.md','AGENTS.md','requirements.txt',
                'config/products.json','manual/SOP.md','manual/visitor-check.md','manual/workflow.*',
                'tools/*.py','tools/capture.mjs','frontend/*.jsx','frontend/*.css',
                'frontend/*.mjs','frontend/*.sh','frontend/README.md',
                'docs/index.html','docs/.nojekyll','docs/assets/dashboard.*',
                'docs/assets/icon.svg','docs/assets/merach.svg'):
    for path in source.glob(pattern):
        if path.is_file() and not path.is_symlink():
            dest=target/path.relative_to(source)
            dest.parent.mkdir(exist_ok=True,parents=True)
            copyfile(path,dest)
(target/'config/schedule.json').write_text(json.dumps(cfg,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('已创建空项目',target,'。请先确认 config/products.json，再采集第一轮。尚未连接 GitHub。')
