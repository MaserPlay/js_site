"""Pack four reviewed single-story galleries sharing their existing city shells."""
import argparse
import json
from pathlib import Path
import runpy

library=runpy.run_path(str(Path(__file__).with_name('pack-project-two-story.py')))
PACK=library['PACK']
REVISION=library['REVISION']
pack_room=library['room_part']
parse=library['parse']
approved=library['glb']['APPROVED_SHARED_SHELL_ROOMS']

PLAIN_REVIEW={'comment placeholder image','comments placeholder',
    'placeholder line','placeholder line.001','placeholder line.002'}

SCREENS={
    '01': (
        ('screen3','screen2'),(0,1,1),
        PLAIN_REVIEW | {'app chat exhibit image','app settings exhibit image','small tablet image'},
        (3,1),
    ),
    '02': (
        ('screenshot_1.webp.001','screenshot_0.webp.001'),(0,1),
        {'ArcadeGames launcher screenshot image','Game display 0 image','COMMENT','COMMENT.001','COMMENT.002'},
        (2,3),
    ),
    '05': (
        ('screen1','screen2.webp.001'),(0,1,1),
        PLAIN_REVIEW | {'old website projects image','old website settings image','small tablet image'},
        (3,1),
    ),
    '07': (
        ('screen1.webp.001','screen2.webp.002'),(0,1,1),
        PLAIN_REVIEW | {'telegram conversation image','bot profile image','small tablet image'},
        (3,1),
    ),
}


def main():
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--candidate-directory',required=True,type=Path,help='Audited six-building export package')
    config=args.parse_args()
    directory=PACK/'project-interiors-v1'
    catalog=json.loads((PACK/'building-catalog.json').read_text('utf-8'))
    manifest=json.loads((directory/'manifest.json').read_text('utf-8'))
    additions={}
    for number,screens in SCREENS.items():
        key='building.avenue.'+number
        name,base_sha,candidate_sha=approved[key]
        source=config.candidate_directory/'buildings'/f'{name}.glb'
        row=next(x for x in catalog['models'] if x['id']==key)
        if row['sha256']!=base_sha or parse(source)[2]!=candidate_sha:
            raise ValueError(f'Unexpected candidate or current catalog model: {name}')
        base=manifest['models'][key]
        if base['sha256']!=base_sha:
            raise ValueError(f'Unexpected current split: {name}')
        target=f'{name}.{REVISION}.interior.glb'
        room=pack_room(name,number,directory/base['interior'],source,screens_config=screens)
        (directory/target).write_bytes(room)
        additions[key]={'id':REVISION,'sourceSha256':candidate_sha,
                        'shell':base['shell'],'interior':target}
        print(f'{name}: unchanged {base["shell"]}; {len(room):,} bytes deferred')
    # The caller reviews and merges these additions; unrelated revisions remain untouched.
    print(json.dumps(additions,indent=2))


if __name__=='__main__':
    main()

