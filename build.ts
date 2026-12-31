import * as fs from 'fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import * as path from 'path';
import processThis from 'process';
import * as UglifyJS from 'uglify-js';
import * as ts from 'typescript';
import { styleText } from 'node:util';
import * as process from "node:child_process";
import chokidar from 'chokidar'; // умного watch

var server: process.ChildProcess | null = null

const srcDir = './';      // Исходная папка
const destDir = './build'; // Папка назначения

const startScript = "index.js"

const ignoredFiles = new Set(["readme.md", "tsconfig.json", "build.js", "js_final.zip", "update_and_release.bat", ".gitignore"]);
const ignoredDirs = new Set([".git", "build", "node_modules", "test", "images_for_readme", ".github"]);

const privateContentDirs = new Set(['Tests', 'Tools', '\u0414\u043e\u043a\u0443\u043c\u0435\u043d\u0442\u044b']);

function isPrivateContentPath(file: string): boolean {
  const [scope, project, group] = path.relative(srcDir, file).split(path.sep);
  return scope === 'content' && !!project && !!group && privateContentDirs.has(group);
}

const args = {
  watch: processThis.argv.some((e) => e == "--watch" || e == "-w"),
  clear: processThis.argv.some((e) => e == "--clear" || e == "-c"),
  help: processThis.argv.some((e) => e == "--help" || e == "-h"),
  start: processThis.argv.some((e) => e == "--start" || e == "-s"),
  open: processThis.argv.some((e) => e == "--open" || e == "-o"),
}

function printTips() {
  function getScriptName(): string {
    // В Node.js имя файла можно получить из process.argv[1]
    const path = processThis.argv[0].split(/[\\/]/).pop() + " " + processThis.argv[1].split(/[\\/]/).pop();
    return path || styleText("bold", 'Unknow script name');
  }
  console.log(`Usage ${styleText("blue", getScriptName())}:`);
  console.log(`\t${styleText("green", "--watch -w")} to enable incremental watch mode (TS + Static assets)`);
  console.log(`\t${styleText("green", "--open -o")} to open browser`);
  console.log(`\t${styleText("green", "--start -s")} start server`);
  console.log(`\t${styleText("green", "--clear -c")} to clear build folder`);
  console.log(`\t${styleText("green", "--help -h")} prints this help text`);
}

function deleteFolderInit() {
  var deleteFolderRecursive = function (recursePath: string) {
    if (fs.existsSync(recursePath)) {
      fs.readdirSync(recursePath).forEach(function (file, index) {
        var curPath = path.join(recursePath, file);
        if (fs.lstatSync(curPath).isDirectory()) { // recurse
          deleteFolderRecursive(curPath);
        } else { // delete file
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(recursePath);
    }
  };
  if (fs.existsSync(destDir)) {
    console.log("Deleting...")
    // Keep the generated root itself: Windows can hold a directory handle
    // even when every generated child is removable. A rebuild only needs
    // an empty destination, not removal/recreation of the directory.
    const root = path.resolve(destDir);
    const expected = path.resolve(srcDir, 'build');
    const real = fs.realpathSync(root);
    const equals = (a: string, b: string) => processThis.platform === 'win32'
      ? a.toLowerCase() === b.toLowerCase() : a === b;
    if (!equals(root, expected) || !equals(real, root) || !fs.lstatSync(root).isDirectory())
      throw new Error('Refusing to clean an unexpected build directory: ' + root);
    for (const entry of fs.readdirSync(root)) {
      const child = path.join(root, entry);
      if (fs.lstatSync(child).isDirectory()) deleteFolderRecursive(child);
      else fs.unlinkSync(child);
    }
    console.log("Deleting complete!")
  } else {
    console.error("Dir not need to be deleted")
  }
}

async function copyFiles(src: string, dest: string) {
  await fs.promises.mkdir(dest, { recursive: true }); // Создаем папку назначения


  const entries = await fs.promises.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory() && (ignoredDirs.has(entry.name) || isPrivateContentPath(path.join(src, entry.name)))) {
      continue;
    }

    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyFiles(srcPath, destPath); // Рекурсивно обрабатываем папки
    } else if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.mts')) {

      if (ignoredFiles.has(entry.name.toLowerCase())) {
        continue;
      }
      await fs.promises.copyFile(srcPath, destPath); // Копируем файлы, кроме .ts
      console.log(`Copied: ${srcPath} -> ${destPath}`);
    }
  }
}

async function copyFilesInit() {
  await copyFiles(srcDir, destDir)
  console.log('Copying completed.')
}

/** Opt-in manifests for any content project, independent of checkout/build timestamps. */
async function writeAssetVersions() {
  const contentRoot = path.join(destDir, 'content');
  for (const project of await fs.promises.readdir(contentRoot, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const folder = path.join(contentRoot, project.name);
    const server = path.join(folder, 'Server');
    const configFile = path.join(server, 'asset-versions.config.json');
    if (!fs.existsSync(configFile)) continue;
    const config = JSON.parse(await fs.promises.readFile(configFile, 'utf8')) as {
      publicDirectory: string; include: string[]; extensions: string[]; precompressBrotli?: string[];
    };
    const validRelative = (value: string) => typeof value === 'string' &&
      value.split('/').every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..');
    if (!validRelative(config.publicDirectory) || !Array.isArray(config.include) || !config.include.every(validRelative) ||
        !Array.isArray(config.extensions) || !config.extensions.every(ext => /^[a-z0-9]+$/i.test(ext)) ||
        (config.precompressBrotli!==undefined&&(!Array.isArray(config.precompressBrotli)||!config.precompressBrotli.every(validRelative)))) {
      throw new Error('Invalid asset version manifest config: ' + configFile);
    }
    const root = path.join(folder, config.publicDirectory);
    const extensions = new Set(config.extensions.map(ext => '.' + ext.toLowerCase()));
    const versions: Record<string, string> = {};
    for (const include of config.include) {
      const directory = path.join(root, include);
      const entries = await fs.promises.readdir(directory, { recursive: true, withFileTypes: true });
      // Stream files one by one, including large binary assets, without retaining them in memory.
      for (const entry of entries) {
        if (!entry.isFile() || !extensions.has(path.extname(entry.name).toLowerCase())) continue;
        const file = path.join(entry.parentPath, entry.name);
        const digest = createHash('sha256');
        for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
        versions[path.relative(root, file).split(path.sep).join('/')] = digest.digest('hex');
      }
    }
    await fs.promises.writeFile(path.join(server, 'asset-versions.json'), JSON.stringify(versions), 'utf8');
    // Only explicitly listed immutable GLBs. The private, SHA-addressed companion
    // decodes to exactly the published bytes and never changes the public URL/hash.
    if(config.precompressBrotli?.length){
      const directory=path.join(server,'.precompressed-brotli');
      await fs.promises.mkdir(directory,{recursive:true});
      for(const relative of config.precompressBrotli){
        const sha=versions[relative];
        if(!sha||!relative.endsWith('.glb'))throw Error('Invalid precompressed GLB: '+relative);
        const source=await fs.promises.readFile(path.join(root,relative));
        const compressed=brotliCompressSync(source,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:9}});
        if(!brotliDecompressSync(compressed).equals(source)||createHash('sha256').update(source).digest('hex')!==sha)
          throw Error('Brotli round-trip/hash mismatch: '+relative);
        if(compressed.length<source.length){
          await fs.promises.writeFile(path.join(directory,sha+'.br'),compressed);
          console.log('Precompressed Brotli: '+relative+' -> '+compressed.length+' bytes');
        }
      }
    }
  }
}

function runTsc() {
  console.log("Run tsc...")
  process.execSync("tsc", { stdio: 'inherit' })
  console.log("tsc completed!")
}

function runTscWatch() {
  console.log("Run tsc in --watch mode...")
  process.spawn(
    processThis.execPath,
    [path.resolve("node_modules/typescript/bin/tsc"), "--watch"], { stdio: 'inherit' })
}

function runServer(open: boolean) {

  const startLambda = () => {
    console.log("Run server...")
    const forkArgs = [] as string[]
    if (args.open) {
      forkArgs.push("--open")
    }
    server = process.fork(startScript, forkArgs, {
        cwd: destDir,
        stdio: "inherit"
    })

    server.on("error", console.error);
    server.on("message", console.log)
  };

  if (server &&
      server.exitCode === null &&
      server.signalCode === null
      ) {
    console.log("Stopping server...")
    server?.once("exit", startLambda)
    server.kill()
  } else {
    startLambda()
  }
}


// Browser-only minification and import rewriting developed with ChatGPT assistance.
const jsExt = /\.(m?js)$/;
const minJsExt = /\.min\.(m?js)$/;
const minPathFor = (file: string) => file.replace(jsExt, '.min.$1');

// Keep the pinned, licensed third-party modules intact; gzip is handled by Express.
const cityThreeVersion = '0.186.1';
const cityThreeFiles = ['LICENSE', 'build/three.module.js', 'build/three.core.js',
  'examples/jsm/controls/OrbitControls.js', 'examples/jsm/loaders/GLTFLoader.js',
  'examples/jsm/libs/meshopt_decoder.module.js', 'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/utils/SkeletonUtils.js'];
async function copyCityThreeVendor(): Promise<void> {
  if (!fs.existsSync(path.join(srcDir, 'content/3dPortfolio/Public'))) return;
  const source = path.resolve('node_modules/three');
  const pkg = JSON.parse(await fs.promises.readFile(path.join(source,'package.json'),'utf8')) as {version:string};
  if(pkg.version!==cityThreeVersion)throw new Error('Update the city vendor import map when updating Three.js');
  const target=path.resolve(destDir,'static/vendor/three-'+cityThreeVersion);
  for(const name of cityThreeFiles){
    const destination=path.join(target,name);
    await fs.promises.mkdir(path.dirname(destination),{recursive:true});
    await fs.promises.copyFile(path.join(source,name),destination);
  }
}

function isClientScript(file: string): boolean {
  const parts = path.relative(destDir, file).split(path.sep);
  if(parts[0]==='static'&&parts[1]==='vendor')return false;
  return ['static', 'content'].includes(parts[0]) &&
    !parts.includes('scripts') && !parts.includes('Server') && !/^server\.(m?js)$/.test(path.basename(file)) &&
    jsExt.test(file) && !minJsExt.test(file);
}

async function browserEntries(): Promise<string[]> {
  const staticDir = path.join(destDir, 'static');
  const staticFiles = await fs.promises.readdir(staticDir, { recursive: true, withFileTypes: true });
  const entries = staticFiles
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .filter(isClientScript);

  const contentDir = path.join(destDir, 'content');
  for (const page of await fs.promises.readdir(contentDir, { withFileTypes: true })) {
    if (!page.isDirectory()) continue;
    const pageDir = path.join(contentDir, page.name);
    const locations = [pageDir, path.join(pageDir, 'Public')];
    for (const entryDir of locations) {
      if (!fs.existsSync(entryDir)) continue;
      for (const entry of await fs.promises.readdir(entryDir, { withFileTypes: true })) {
      // The shared layout loads index.js; pages may also load index.mjs or a browser bundle.
      if (entry.isFile() && /^(index\.(m?js)|[^.]+\.bundle\.js)$/.test(entry.name)) {
          entries.push(path.join(entryDir, entry.name));
        }
      }
    }
  }
  return entries;
}

function rewriteClientImports(code: string, file: string, visitDependency: (file: string) => void): string {
  const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const edits: { start: number; end: number; text: string }[] = [];
  function visit(node: ts.Node) {
    let specifier: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier;
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      specifier = node.arguments[0];
    }

    if (specifier && (ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier))) {
      const local = /^(\.{1,2}\/[^?#]+)([?#].*)?$/.exec(specifier.text);
      if (local) {
        const [, originalPath, queryOrHash = ''] = local;
        const target = path.resolve(path.dirname(file), originalPath);
        if (isClientScript(target) && fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
          visitDependency(target);
          edits.push({
            start: specifier.getStart(tree),
            end: specifier.getEnd(),
            text: JSON.stringify(minPathFor(originalPath) + queryOrHash)
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  for (const { start, end, text } of edits.reverse()) {
    code = code.slice(0, start) + text + code.slice(end);
  }
  return code;
}

const minifiedSources = new Map<string, string>();

async function miniBuildJs() {
  const pending = await browserEntries();
  const visited = new Set<string>();
  for (const entry of pending) {
    const file = path.resolve(entry);
    if (visited.has(file)) continue;
    visited.add(file);

    const original = await fs.promises.readFile(file, 'utf8');
    const withMinImports = rewriteClientImports(original, file, dependency => pending.push(dependency));
    const minPath = minPathFor(file);
    if (minifiedSources.get(file) === withMinImports && fs.existsSync(minPath)) continue;

    // Retain the opt-in city first-frame breakpoint only in its entry module.
    const cityEntry = file === path.resolve(destDir, 'content/3dPortfolio/Public/index.mjs');
    const minified = UglifyJS.minify(withMinImports, { module: file.endsWith('.mjs'),
      compress: { drop_debugger: !cityEntry } });
    if (minified.error) {
      throw new Error('Uglify failed: ' + file, { cause: minified.error });
    }

    await fs.promises.writeFile(minPath, minified.code, 'utf8');
    minifiedSources.set(file, withMinImports);
    console.log('Minified: ' + path.relative(destDir, minPath));
  }
}

function clearBuildDir() {
  var deleteFolderRecursive = function (recursePath: string) {
    if (fs.existsSync(recursePath)) {
      fs.readdirSync(recursePath).forEach(function (file, index) {
        var curPath = path.join(recursePath, file);
        const ignoredFiles = ["build.js", "node_modules", "build", "js_final.zip", "update_and_release.bat", "package.json", "package-lock.json"];

        if (ignoredFiles.includes(curPath.toLowerCase())) {
          return;
        }
        if (fs.lstatSync(curPath).isDirectory()) { // recurse
          deleteFolderRecursive(curPath);
        } else { // delete file
          fs.unlinkSync(curPath);
        }
      });
      fs.rmdirSync(recursePath);
    }
  };
  if (fs.existsSync(destDir)) {
    console.log("Deleting...")
    deleteFolderRecursive(destDir)
    console.log("Deleting complete!")
  } else {
    console.error("Dir not need to be deleted")
  }
}

(async function () {
  if (args.help) {
    printTips()
    return
  }
  deleteFolderInit()

  if (args.clear) {
    try {
      clearBuildDir()
    } catch (e) {
      if (e instanceof Error) {
        console.error(e.name + "\n" + e.message + "\n" + e.stack)
      } else {
        console.error(e);
      }
    }
    console.log("Clearing finished!")
  } else if (args.watch) {
    await copyCityThreeVendor();
    runTscWatch();
    const watcher = chokidar.watch(srcDir, {
      ignored: [
        isPrivateContentPath,
        ...Array.from(ignoredDirs).map(d => `**/${d}/**`),
        ...Array.from(ignoredFiles).map(f => `**/${f}`)
      ],
      persistent: true,
    })

    async function onChange(srcPath: string) {
      // Если это TS файл — его обработает сам tsc --watch, этот скрипт его игнорирует
      if (srcPath.endsWith('.ts') || srcPath.endsWith('.mts')) return;

      // Вычисляем путь назначения в папке build
      const relativePath = path.relative(srcDir, srcPath);
      const destPath = path.join(destDir, relativePath);
      // Проверяем игнорирование
      const parts = relativePath.split(path.sep);
      if (parts.some(part => ignoredDirs.has(part)) || isPrivateContentPath(srcPath)) return;
      if (ignoredFiles.has(path.basename(srcPath).toLowerCase())) return;

      try {
        // Создаем директорию, если её нет
        await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
        // Копируем файл
        await fs.promises.copyFile(srcPath, destPath);
        console.log(`[Watch - Copied] ${srcPath} -> ${destPath}`);
      } catch (err) {
        console.error(styleText("red", `[Watch - Error] Failed to process ${srcPath}: ${err}`));
      }

    }
    watcher.on("add", onChange)
    watcher.on("change", onChange)

    // Refreshing the minified module graph developed with ChatGPT assistance.
    let minifyTimer: ReturnType<typeof setTimeout> | undefined;
    let minifyQueue = Promise.resolve();

    function onBuildChange(srcPath: string) {
      if (isClientScript(srcPath)) {
        clearTimeout(minifyTimer);
        // Wait for tsc to emit all siblings before resolving their imports.
        minifyTimer = setTimeout(() => {
          minifyQueue = minifyQueue.then(miniBuildJs).catch(console.error);
        }, 100);
      }

      if (
        args.start &&
        path.resolve(srcPath) === path.resolve(destDir, startScript)
      ) {
        runServer(false)
      }
    }

    // Дополнительный трюк: отслеживаем, когда сам TSC обновляет скомпилированные .js файлы в папке build, 
    // чтобы автоматически перезапускать минификацию ТОЛЬКО для них!
    const buildWatcher = chokidar.watch(destDir, { persistent: true });
    buildWatcher.on('change', onBuildChange);
    buildWatcher.on('add', onBuildChange);

    if (args.start) {
      runServer(args.open)
    }

  } else {
    await copyFilesInit()
    runTsc()
    await miniBuildJs()
    await copyCityThreeVendor()
    await writeAssetVersions()
    console.log("Finish!")
  }

  if (args.start) {
    runServer(args.open)
  }

})().catch((error) => {
  console.error(error);
  processThis.exitCode = 1;
});
