"""Bound actual input bytes before upload on the explicitly admitted UI-only route.
No billing observation and no deletion/credential/provider operation.
"""
import glob, os, pathlib, stat, sys
CAPS={'pages':160*1024*1024,'rollback':256*1024*1024,'evidence':32*1024*1024}

def checked_path(path, roots):
    # Validate the lexical path before glob can follow a directory symlink.
    # Resolving the final file alone would accept aliases within the same root.
    if '..' in path.parts:
        raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
    for root in roots:
        if path.is_relative_to(root):
            current = root
            for part in path.relative_to(root).parts:
                current = current / part
                if current.is_symlink():
                    raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
            return
    raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')

def measure(kind, patterns, workspace, temp, allow_empty=False):
    cap=CAPS[kind]; roots=[pathlib.Path(x).absolute() for x in (workspace,temp)]
    if any(not root.is_dir() or root.is_symlink() for root in roots):
        raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
    if allow_empty and kind != 'evidence':
        raise ValueError('ORDINARY_ARTIFACT_EMPTY')
    checked=set(); total=0
    def add(path):
        nonlocal total
        p=pathlib.Path(path)
        checked_path(p, roots)
        resolved=p.resolve(strict=True)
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
        path=roots[0]/pattern
        # The reviewed upload patterns use wildcards only in the filename.
        if glob.has_magic(str(path.parent)) or path.name=='**':
            raise ValueError('ORDINARY_UNSAFE_ARTIFACT_PATH')
        checked_path(path, roots)
        matches=glob.glob(str(path))
        if not matches and not allow_empty:
            raise ValueError('ORDINARY_ARTIFACT_EMPTY')
        for match in matches:add(match)
    if not checked and not allow_empty:raise ValueError('ORDINARY_ARTIFACT_EMPTY')
    return {'kind':kind,'inputUpperBoundBytes':total,'files':len(checked),'limitBytes':cap}
if __name__=='__main__':
    print(measure(sys.argv[1],os.environ['ORDINARY_UPLOAD_PATHS'].splitlines(),os.environ['GITHUB_WORKSPACE'],os.environ['RUNNER_TEMP'],sys.argv[2]=='true'))
