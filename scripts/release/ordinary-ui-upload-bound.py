"""Bound actual input bytes before upload on the explicitly admitted UI-only route.
No billing observation and no deletion/credential/provider operation.
"""
import glob, os, pathlib, stat, sys
CAPS={'pages':160*1024*1024,'rollback':256*1024*1024,'evidence':32*1024*1024}
def measure(kind, patterns, workspace, temp, allow_empty=False):
    cap=CAPS[kind]; roots=[pathlib.Path(x).resolve(strict=True) for x in (workspace,temp)]
    checked=set(); total=0
    def add(path):
        nonlocal total
        p=pathlib.Path(path);resolved=p.resolve(strict=True)
        if not any(resolved.is_relative_to(root) for root in roots) or p.is_symlink(): raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
        mode=p.lstat().st_mode
        if stat.S_ISDIR(mode):
            for child in p.iterdir(): add(child)
        elif stat.S_ISREG(mode):
            if resolved in checked:return
            checked.add(resolved);total+=p.stat().st_size+1024
            if total>cap or len(checked)>2000:raise ValueError('ORDINARY_ARTIFACT_BOUND')
        else:raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
    for pattern in patterns:
        pattern=pattern.strip()
        if not pattern or pattern.startswith('!'):continue # conservative upper bound includes exclusions
        if not pathlib.Path(pattern).is_absolute():pattern=str(pathlib.Path(workspace)/pattern)
        for path in glob.glob(pattern,recursive=True):add(path)
    if not checked and not allow_empty:raise ValueError('ORDINARY_ARTIFACT_EMPTY')
    return {'kind':kind,'inputUpperBoundBytes':total,'files':len(checked),'limitBytes':cap}
if __name__=='__main__':
    print(measure(sys.argv[1],os.environ['ORDINARY_UPLOAD_PATHS'].splitlines(),os.environ['GITHUB_WORKSPACE'],os.environ['RUNNER_TEMP'],sys.argv[2]=='true'))
