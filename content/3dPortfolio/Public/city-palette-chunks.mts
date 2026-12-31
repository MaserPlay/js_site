// Byte-audited untextured RGB palette alternatives; original v3 collision manifest remains unchanged.
import type { CityChunkManifest, ChunkFile, CityCoreAlternate } from "./city-chunks.mjs";
const certifiedPalette = [
  {
    "id": "city-chunk-01",
    "sourceSha256": "1068a55e8cbb7582652d7ff1d1f7a840ab3f5234a776c17e45a988929f49c827",
    "file": "city-chunk-01.palette-v2.glb",
    "bytes": 1323544,
    "gzipBytes": 353128,
    "sha256": "8a8045f77e9db5a3c2e9ecc418ca8ae974902248d388f898acd650da40f47f0c"
  },
  {
    "id": "city-chunk-02",
    "sourceSha256": "8131a88143abf7e9faafa25f5b7bd05955ad06f20edbdb997063b2fdb121157c",
    "file": "city-chunk-02.palette-v2.glb",
    "bytes": 2401664,
    "gzipBytes": 838743,
    "sha256": "c12509ffd300465c07b600367f828e434ae94c001f45bb5948933356ef1c4c07"
  },
  {
    "id": "city-chunk-05",
    "sourceSha256": "87460b6ce96c1cfdb3a7bb013e53de6240ac95f723d68a7f430c5ee47935fbc3",
    "file": "city-chunk-05.palette-v2.glb",
    "bytes": 541612,
    "gzipBytes": 298153,
    "sha256": "0aac80585fc7c51e5e39584cbb12a50098362072544c9adc7ac06de785957cc5"
  },
  {
    "id": "city-chunk-07",
    "sourceSha256": "dce234971d727d35c5f4ab2bd434b993b40e25ea1ed73261968a7582d145223f",
    "file": "city-chunk-07.palette-v2.glb",
    "bytes": 864456,
    "gzipBytes": 167701,
    "sha256": "620bbe3235827c82310c8bcec05b2cf28ff8300f6e88194738e700fd00c9f428"
  },
  {
    "id": "city-chunk-08",
    "sourceSha256": "5b5e886c5872e462132994b43d4125a6899cbc0f09cc19389572a4ef16233a37",
    "file": "city-chunk-08.palette-v2.glb",
    "bytes": 361132,
    "gzipBytes": 79654,
    "sha256": "4706ce55501cbb5abdf6f2723b298f7ae7c198e580b9b9229fcb091793575512"
  },
  {
    "id": "city-chunk-10",
    "sourceSha256": "1df35f803a8587c791db666030986b5053364101fa8fd0a73d032b8fa86ad76a",
    "file": "city-chunk-10.palette-v2.glb",
    "bytes": 239508,
    "gzipBytes": 82889,
    "sha256": "aa477324c9f898fcceb17414c8e2b880e06bf2595a297960477d694b92d96c7b"
  },
  {
    "id": "city-chunk-12",
    "sourceSha256": "492ad69a57da82b1de7836d3c5ee3cc19b38a211449a1758c2a59d8ab562d24e",
    "file": "city-chunk-12.palette-v2.glb",
    "bytes": 178256,
    "gzipBytes": 34722,
    "sha256": "aea8dba22b466e3d0c87cad827f815481d8467826423aec98aa797ed9571a169"
  },
  {
    "id": "city-chunk-13",
    "sourceSha256": "9fcbad62a67b771410b1e3aef5146bde2eea2dde7b40bf8c6396915487883481",
    "file": "city-chunk-13.palette-v2.glb",
    "bytes": 369984,
    "gzipBytes": 133394,
    "sha256": "6f8905e0b7fce3b1eaed5cc00410d5addb6688221c0eecb9aa12b8d4c24fd2f0"
  },
  {
    "id": "city-chunk-14",
    "sourceSha256": "bd2a0565c6d5b6a177ec1f58ab8028b7a90317574395b0a0c2ec6f7ac3470f3d",
    "file": "city-chunk-14.palette-v2.glb",
    "bytes": 312748,
    "gzipBytes": 84997,
    "sha256": "1c7edeec3edb0c005fd918be1b9c2e2cb48212800dcd31ae8d357dae0254f11f"
  },
  {
    "id": "city-chunk-15",
    "sourceSha256": "c4158f13433f10dd32cd74ad866e6fd785f10dc4f42513cd27d6cccbabc50431",
    "file": "city-chunk-15.palette-v2.glb",
    "bytes": 1776560,
    "gzipBytes": 166352,
    "sha256": "1bfb8ea6aae27f1beb4633eadc381952cd7b4933c9f401728058baaaa78e396a"
  },
  {
    "id": "city-chunk-16",
    "sourceSha256": "46d1a873d082e6d8d5a6f2b853dd8b268991ec634fc06877b033ee503229f5f7",
    "file": "city-chunk-16.palette-v2.glb",
    "bytes": 1052420,
    "gzipBytes": 218542,
    "sha256": "ec82b29fe13fb2dfb3041f42b77d0a35d326658056565793b98e76942ed8948d"
  },
  {
    "id": "city-chunk-17",
    "sourceSha256": "b0f6b70c7ece31ad2d78851a7705aeae32d02d17b44a79ae59b30469d05519c4",
    "file": "city-chunk-17.palette-v2.glb",
    "bytes": 1041496,
    "gzipBytes": 431130,
    "sha256": "c11bd48b950d426a102de2612aa9ea50dd44f01b040e89904d583841492ae9de"
  },
  {
    "id": "city-chunk-18",
    "sourceSha256": "d038d67f9851c445ffb0e70d4a5f56901f278d9dddd137e79508b090b694a4b5",
    "file": "city-chunk-18.palette-v2.glb",
    "bytes": 439816,
    "gzipBytes": 63546,
    "sha256": "da2bc61a1b28605edd6060e9fa1c3bf5765acbac3a84626a814fa33c4b03d44c"
  },
  {
    "id": "city-chunk-19",
    "sourceSha256": "2a05aa84f3f4380546a2c0c34b061b93a2675b1813fb77519d08275caa50e36b",
    "file": "city-chunk-19.palette-v2.glb",
    "bytes": 845936,
    "gzipBytes": 358095,
    "sha256": "c6053a96c1648488e5350dcd006439c0333b6bf242dfb1b54b5782bd559f7248"
  },
  {
    "id": "city-chunk-22",
    "sourceSha256": "1fcaadd746a9356d3f16d60d503fb6340634cef216c2a0cf0383ec53d34e5f0b",
    "file": "city-chunk-22.palette-v2.glb",
    "bytes": 352208,
    "gzipBytes": 76930,
    "sha256": "c284b1442b147811825b594cb97f20dbc1ca872774d9df9405116084658a1933"
  },
  {
    "id": "city-chunk-23",
    "sourceSha256": "e566d7b582280c329a18cf44beb0fb897eb0d52671b8328001c7d50a03db31e9",
    "file": "city-chunk-23.palette-v2.glb",
    "bytes": 1016252,
    "gzipBytes": 211026,
    "sha256": "5f67584150ba4b3ba090e05073797378ecdac125975dba777dfb6300a0c217fd"
  },
  {
    "id": "city-chunk-24",
    "sourceSha256": "a7052b17cddec75b38e680fea43a999a51b8566cd6a6e88a464ac4c524d19e2a",
    "file": "city-chunk-24.palette-v2.glb",
    "bytes": 350688,
    "gzipBytes": 76123,
    "sha256": "47459a3333e12fa3100610f3c990882e827329b6585f93e4f70cc78330701762"
  },
  {
    "id": "city-chunk-26",
    "sourceSha256": "074f47fadf7ae44369b0969f0c63af4f74809d2ef175f91d4c93db6e02fa82a1",
    "file": "city-chunk-26.palette-v2.glb",
    "bytes": 1283624,
    "gzipBytes": 486140,
    "sha256": "793e8f0b867de56bcb812006e3d9bc2483d50ecbf6372e49fc1e5d451007b4b2"
  },
  {
    "id": "city-chunk-27",
    "sourceSha256": "10ee384ad4065955a5fff54cbf94ccb74261afaf3f1c197aea416c0f1543a97f",
    "file": "city-chunk-27.palette-v2.glb",
    "bytes": 310376,
    "gzipBytes": 72099,
    "sha256": "ca8b3c9b2641ffbeb6728f4d807e69b694efa26307c2b5d4e8dd189ef43b615c"
  },
  {
    "id": "city-chunk-28",
    "sourceSha256": "9d84ea18357516cd90455e9e4fdbc66198e7a082445d02a63a990004a5e5a39a",
    "file": "city-chunk-28.palette-v2.glb",
    "bytes": 1024036,
    "gzipBytes": 303489,
    "sha256": "ecea23d5473911aab4a7cce3225c7ab8184d6f15c4f181aecce79664ad5bdb50"
  },
  {
    "id": "city-chunk-29",
    "sourceSha256": "49c97e9046d20e965be457a80ce8ebb29d0f7727e1c990b49a2f77f61cf693eb",
    "file": "city-chunk-29.palette-v2.glb",
    "bytes": 534176,
    "gzipBytes": 126172,
    "sha256": "4ed0b20cf1f07a86407ce3e201fa849f12bbab707e238e15442926ba94f0ffb7"
  }
] as const;
export function cityPaletteAlternates<Model>(manifest:CityChunkManifest,load:(url:string,sha256:string,signal?:AbortSignal)=>Promise<Model>,available?:(file:string,sha256:string)=>boolean):ReadonlyMap<string,CityCoreAlternate<Model>> {
    const result=new Map<string,CityCoreAlternate<Model>>();
    for(const row of certifiedPalette){
        const source=manifest.chunks.find(c=>c.id===row.id);
        if(!source||source.sha256!==row.sourceSha256)continue;
        const file:ChunkFile={file:row.file,bytes:row.bytes,gzipBytes:row.gzipBytes,sha256:row.sha256};
        if(file.gzipBytes>=source.gzipBytes||available&&!available(file.file,file.sha256))continue;
        result.set(row.id,{file,load});
    }
    return result;
}
