// Certified lossless project-shell alternatives. Original/revision contracts,
// collision and texture data are unchanged. Only select when both exact
// content hashes appear in the current build's asset version map.
const certified = [
  {
    "file": "AppAi.shell.glb",
    "candidate": "AppAi.shell.compact-v1.glb",
    "sourceSha256": "86630c33c23bb7402860be834115699164959c58b7142819465cb84506829598",
    "sha256": "96c23f94157a813cae6c873da62885f969f0c69cee73bf5d96a5dd45ee882794",
    "gzipBefore": 251680,
    "gzipAfter": 222884
  },
  {
    "file": "ArcadeGames.astra-r1.shell.glb",
    "candidate": "ArcadeGames.astra-r1.shell.compact-v1.glb",
    "sourceSha256": "35363c7f5b6d97435a3c45c47fc0ed3b15c7946dfb5953ec82a048563bf68f07",
    "sha256": "0e3dc6d7f6f50b61ba5e72a8c461931c970c81f528d4d3610dfc56c9c9e4e2d3",
    "gzipBefore": 210465,
    "gzipAfter": 151299
  },
  {
    "file": "ArcadeGames.shell.glb",
    "candidate": "ArcadeGames.shell.compact-v1.glb",
    "sourceSha256": "bbb82715e861043b45ffc84e2eec3f06f59f65902d54fc37c7ac72041097b675",
    "sha256": "d6c47b1118b820eab61ec202ac948ba228666d504e496d036e59a1c3ccbed140",
    "gzipBefore": 169361,
    "gzipAfter": 150229
  },
  {
    "file": "EscapeFromLava.shell.glb",
    "candidate": "EscapeFromLava.shell.compact-v1.glb",
    "sourceSha256": "5d3fcfc75418dded55763ae4f462e7e1493ee96a666d7816a4e0accbf8edfcf4",
    "sha256": "e72754e07580bd2701119b1a1c1decc3583bc7df30e29d73048a65eda7bf2358",
    "gzipBefore": 262609,
    "gzipAfter": 181709
  },
  {
    "file": "FenesyyySupport.shell.glb",
    "candidate": "FenesyyySupport.shell.compact-v1.glb",
    "sourceSha256": "42e2f67112f24a95176107dcb532ec99ff4e31bddbfef55e8f99850a1fd500a5",
    "sha256": "7ae4bedb0948b9364a9db9e5e1b9606f171f905f35ed03c43c3b5036b3e89b63",
    "gzipBefore": 354249,
    "gzipAfter": 238330
  },
  {
    "file": "FinalContact.shell.glb",
    "candidate": "FinalContact.shell.compact-v1.glb",
    "sourceSha256": "646eeec7b973bfcf21a1ff009888804d1c99febd9490bc04fbcd90b7ba4af3d7",
    "sha256": "ac98f919f426877257835ee9558c44171a5459a7c5d5074532468219de4dd7f1",
    "gzipBefore": 460515,
    "gzipAfter": 313752
  },
  {
    "file": "GamesM2023.shell.glb",
    "candidate": "GamesM2023.shell.compact-v1.glb",
    "sourceSha256": "5f3711de047f68abe748c473a34e59bb8cbbfc5143d43b13e410dd9d3ce10c42",
    "sha256": "bfb0bace451661c0a5bdcb3a3aabb4a79dba6d9313a6cb2131d509e758dcb0c3",
    "gzipBefore": 282643,
    "gzipAfter": 242280
  },
  {
    "file": "QuickVox.shell.glb",
    "candidate": "QuickVox.shell.compact-v1.glb",
    "sourceSha256": "e9525a6e22fd4970503753b7a0fca13f5c4fec8ca27980d7c98e01c9575b1cea",
    "sha256": "f596380d02f08313df83c41c1025d9c07382a5d26c32f82e30b804a1785bbbb7",
    "gzipBefore": 693383,
    "gzipAfter": 621263
  },
  {
    "file": "TelegramBot.shell.glb",
    "candidate": "TelegramBot.shell.compact-v1.glb",
    "sourceSha256": "e1a89c592c2ab9d998386537f2e887461f4c88aa0c472545f356b5a1c82d5949",
    "sha256": "4bf751acad05208e280657bf93c2090ba69198520c8c278c0475e1c592ba460f",
    "gzipBefore": 288595,
    "gzipAfter": 251658
  }
] as const;
const compactMorph = {
    "file": "QuickVox.shell.glb",
    "candidate": "QuickVox.shell.compact-v2.glb",
    "sourceSha256": "e9525a6e22fd4970503753b7a0fca13f5c4fec8ca27980d7c98e01c9575b1cea",
    "sha256": "b9a09ade0f4b7f54453302601e75b3c3e3c0919274824e9abfc8395905a6f48f",
    "gzipBefore": 693383,
    "gzipAfter": 624715
} as const;
type CompactShell = typeof certified[number]|typeof compactMorph;
const alternatives = new Map<string,CompactShell>(certified.map(row=>[row.file,row]));
const version = (value:string) => {
    try { return new URL(value,'https://local.invalid/').searchParams.get('v'); }
    catch { return null; }
};
export function compactProjectShell(
    file:string, path:(name:string)=>string, search:string, mobile=false,
):{url:string;sha:string}|undefined {
    const params = new URLSearchParams(search), choice=params.get('project-compact-shells');
    if(choice==='0'||(params.get('debug')==='1'&&choice!=='1'))return;
    const morphChoice=params.get('project-compact-morph');
    const morph=morphChoice==='1'||(mobile&&morphChoice!=='0'&&params.get('debug')!=='1');
    const rows=[...(file===compactMorph.file&&morph?[compactMorph]:[]),alternatives.get(file)];
    for(const row of rows){
        if(!row)continue;
        const original=path(row.file),candidate=path(row.candidate);
        if(version(original)===row.sourceSha256&&version(candidate)===row.sha256)return {url:candidate,sha:row.sha256};
    }
}
/** Missing assets, network or decoder errors never change the selected
 * project revision: fall back to that revision's original shell only. */
export async function loadCompactProjectShell<T>(
    compact:{url:string;sha:string}|undefined,original:()=>Promise<T>,
    load:(url:string,sha:string)=>Promise<T>,
):Promise<T> {
    if(compact)try{return await load(compact.url,compact.sha);}
    catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;/* retain the authored revision */}
    return original();
}
