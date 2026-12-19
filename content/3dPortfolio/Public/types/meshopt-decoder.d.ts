// The CDN addon exports this decoder at runtime. Use the installed package's
// type because the addon declaration's subpath is not resolved by this tsconfig.
// Developed with ChatGPT assistance.
declare module 'three/addons/libs/meshopt_decoder.module.js' {
    export { MeshoptDecoder } from 'meshoptimizer';
}
